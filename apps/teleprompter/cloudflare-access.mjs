/**
 * Verify Cloudflare Access application JWTs with WebCrypto (Workers-compatible).
 * This deliberately does NOT trust email or subject headers sent by a client.
 * Production protection still requires a correctly configured Cloudflare Access policy.
 */
const jwksCache = new Map();
const jwksInflight = new Map();
const importedKeyCache = new Map();
const verifiedTokenCache = new Map();
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function decodedBytes(segment) {
  if (typeof segment !== "string" || !/^[A-Za-z0-9_-]+$/.test(segment))
    throw new Error("Invalid JWT encoding");
  const s = segment.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "=".repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function decodedJson(segment) {
  return JSON.parse(decoder.decode(decodedBytes(segment)));
}

function bearersFromRequest(request) {
  const seen = new Set();
  const tokens = [];
  const push = (raw) => {
    const cleaned = String(raw || "")
      .trim()
      .replace(/^"|"$/g, "");
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      tokens.push(cleaned);
    }
  };
  push(request.headers.get("Cf-Access-Jwt-Assertion"));
  const cookies = request.headers.get("Cookie") || "";
  for (const match of cookies.matchAll(/(?:^|;\s*)CF_Authorization=([^;]+)/g)) {
    push(match[1]);
  }
  return tokens;
}

function resolveHostAudience(env, requestUrl) {
  const fallback = String(env?.SYLLOVO_CF_ACCESS_AUD || "").trim();
  const rawMap = String(env?.SYLLOVO_CF_ACCESS_AUD_BY_HOST || "").trim();
  if (!rawMap || !requestUrl) return fallback;
  try {
    const hostname = new URL(requestUrl).hostname.toLowerCase();
    const parsed = JSON.parse(rawMap);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const matched = parsed[hostname];
      if (typeof matched === "string" && matched.trim()) return matched.trim();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function validatedConfig(env, requestUrl) {
  const team = String(env?.SYLLOVO_CF_ACCESS_TEAM || "")
    .toLowerCase()
    .trim();
  const aud = resolveHostAudience(env, requestUrl);
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !/^[A-Za-z0-9_-]{8,128}$/.test(aud)) {
    throw new Error("Cloudflare Access is not configured");
  }
  return { team, aud, issuer: `https://${team}` };
}

async function getKeys(team, fetcher, { forceRefresh = false, useSharedCache = true } = {}) {
  const now = Date.now();
  if (useSharedCache) {
    const cached = jwksCache.get(team);
    if (!forceRefresh && cached && cached.expiresAt > now) return cached.keys;
    if (forceRefresh && cached && now - cached.fetchedAt < 10_000) return cached.keys;
    const inflight = jwksInflight.get(team);
    if (inflight) return inflight;
  }
  const invokeFetch =
    typeof fetcher === "function"
      ? (...args) => fetcher.call(globalThis, ...args)
      : (...args) => fetch(...args);
  const load = (async () => {
    const res = await invokeFetch(`https://${team}/cdn-cgi/access/certs`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error("Cloudflare Access certificate lookup failed");
    const payload = await res.json();
    if (!Array.isArray(payload?.keys) || payload.keys.length === 0 || payload.keys.length > 20) {
      throw new Error("Invalid Cloudflare Access keys");
    }
    if (useSharedCache) {
      jwksCache.set(team, { keys: payload.keys, fetchedAt: Date.now(), expiresAt: Date.now() + 5 * 60 * 1000 });
    }
    return payload.keys;
  })();
  if (useSharedCache) {
    jwksInflight.set(team, load);
    try {
      return await load;
    } finally {
      jwksInflight.delete(team);
    }
  }
  return load;
}

/**
 * Returns a verified principal or null. Failure is never interpreted as success.
 */
export async function verifyCloudflareAccess(
  request,
  env,
  { fetcher, nowSeconds = Math.floor(Date.now() / 1000) } = {},
) {
  const useSharedCache = typeof fetcher !== "function";
  const resolvedFetcher = useSharedCache ? (...args) => fetch(...args) : fetcher;
  const config = validatedConfig(env, request?.url);
  const candidates = bearersFromRequest(request);
  for (const jwt of candidates) {
    if (!jwt || jwt.length > 16000) continue;
    const tokenCacheKey = useSharedCache ? `${config.team}|${config.aud}|${jwt}` : "";
    if (tokenCacheKey) {
      const hit = verifiedTokenCache.get(tokenCacheKey);
      if (hit && hit.exp > nowSeconds && hit.cacheUntil > nowSeconds) {
        return hit.principal;
      }
      if (hit) verifiedTokenCache.delete(tokenCacheKey);
    }
    const parts = jwt.split(".");
    if (parts.length !== 3) continue;
    let header, claims;
    try {
      header = decodedJson(parts[0]);
      claims = decodedJson(parts[1]);
    } catch {
      continue;
    }
    if (header?.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length > 256)
      continue;
    if (String(claims?.iss || "").replace(/\/+$/, "") !== config.issuer.replace(/\/+$/, ""))
      continue;
    if (!Array.isArray(claims.aud) && claims.aud !== config.aud) continue;
    if (Array.isArray(claims.aud) && !claims.aud.includes(config.aud)) continue;
    if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= nowSeconds)
      continue;
    if (typeof claims.nbf === "number" && claims.nbf > nowSeconds + 300) continue;
    if (typeof claims.iat === "number" && claims.iat > nowSeconds + 300) continue;
    if (claims.sub !== undefined && (typeof claims.sub !== "string" || claims.sub.length > 256))
      continue;
    const email = String(claims.email || claims.upn || claims.preferred_username || "")
      .toLowerCase()
      .trim();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    const subject = typeof claims.sub === "string" && claims.sub.trim() ? claims.sub.trim() : email;
    try {
      const findJwk = (keys) =>
        keys.find(
          (k) =>
            k.kid === header.kid &&
            k.kty === "RSA" &&
            (!k.alg || k.alg === "RS256") &&
            (!k.use || k.use === "sig"),
        );
      let keys = await getKeys(config.team, resolvedFetcher, { useSharedCache });
      let jwk = findJwk(keys);
      if (!jwk) {
        keys = await getKeys(config.team, resolvedFetcher, { forceRefresh: true, useSharedCache });
        jwk = findJwk(keys);
      }
      if (!jwk) continue;
      const key = await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      const valid = await crypto.subtle.verify(
        { name: "RSASSA-PKCS1-v1_5" },
        key,
        decodedBytes(parts[2]),
        encoder.encode(`${parts[0]}.${parts[1]}`),
      );
      if (valid)
        return {
          provider: "cloudflare-access",
          providerSubject: subject,
          email,
          expiresAt: claims.exp,
        };
    } catch {
      continue;
    }
  }
  return null;
}
