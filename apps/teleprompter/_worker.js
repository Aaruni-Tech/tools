import { verifyCloudflareAccess } from "./cloudflare-access.mjs";

const tenant = "fsm";
const userId = "rupesh";
const allowed = new Set(["rupesh@fullstackmaster.net", "roopkt2@gmail.com"]);
const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { "Cache-Control": "no-store" },
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/library") return env.ASSETS.fetch(request);
    let principal;
    try {
      principal = await verifyCloudflareAccess(request, env);
    } catch {
      return json({ error: "Sign in required" }, 401);
    }
    if (!principal || !allowed.has(principal.email)) return json({ error: "Access denied" }, 403);
    if (!env.LIBRARY_DB) return json({ error: "Storage unavailable" }, 503);
    const db = env.LIBRARY_DB;
    if (request.method === "GET") {
      const files = await db.prepare("SELECT path, body AS text, uploaded_at AS uploadedAt, script_number AS number, recorded FROM teleprompter_files WHERE tenant=? AND user_id=? ORDER BY path").bind(tenant, userId).all();
      const setting = await db.prepare("SELECT body FROM teleprompter_settings WHERE tenant=? AND user_id=?").bind(tenant, userId).first();
      return json({ tenant, user: userId, files: (files.results || []).map(file => ({ ...file, recorded: file.recorded === 1 })), settings: setting ? JSON.parse(setting.body) : {} });
    }
    if (request.method !== "PUT") return json({ error: "Method not allowed" }, 405);
    const length = Number(request.headers.get("Content-Length") || 0);
    if (length > 10_000_000) return json({ error: "Library is too large" }, 413);
    let payload;
    try { payload = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
    const files = payload?.files;
    const settings = payload?.settings;
    if (!Array.isArray(files) || files.length > 1000 || !settings || typeof settings !== "object" || Array.isArray(settings)) return json({ error: "Invalid library" }, 400);
    let total = 0;
    for (const file of files) {
      if (!file || typeof file.path !== "string" || typeof file.text !== "string" || file.path.length > 1000 || !file.path.toLowerCase().endsWith(".txt") || file.path.includes("..") || !Number.isFinite(file.uploadedAt)) return json({ error: "Invalid file" }, 400);
      if ((file.number !== undefined && (!Number.isSafeInteger(file.number) || file.number < 0)) ||
          (file.recorded !== undefined && typeof file.recorded !== "boolean")) return json({ error: "Invalid recording status" }, 400);
      total += file.text.length;
    }
    if (total > 8_000_000) return json({ error: "Library is too large" }, 413);
    const statements = [
      db.prepare("DELETE FROM teleprompter_files WHERE tenant=? AND user_id=?").bind(tenant, userId),
      ...files.map(file => db.prepare("INSERT INTO teleprompter_files (tenant,user_id,path,body,uploaded_at,script_number,recorded) VALUES (?,?,?,?,?,?,?)").bind(tenant,userId,file.path,file.text,file.uploadedAt,file.number ?? 0,file.recorded ? 1 : 0)),
      db.prepare("INSERT INTO teleprompter_settings (tenant,user_id,body) VALUES (?,?,?) ON CONFLICT(tenant,user_id) DO UPDATE SET body=excluded.body").bind(tenant,userId,JSON.stringify(settings)),
    ];
    await db.batch(statements);
    return json({ saved: true, count: files.length });
  },
};
