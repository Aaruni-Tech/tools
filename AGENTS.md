# Aaruni Tech tools

- Keep this monorepo on a single `main` trunk. Use short-lived `feat/` or `fix/` branches, merge and delete them after checks.
- Run builds, tests, and Cloudflare deployment on the Aaruni compute cluster, never on Rupesh's laptop unless explicitly asked.
- Store temporary work under `~/.aaruni-cloud/work/`.
- Do not create GitHub Actions workflows.
- Use Aaruni Tech branding and the canonical footer. Keep reading controls mobile friendly and the teleprompter stage black with white text as requested.
- Keep tools private data behind Cloudflare Access and verified identity. Never trust a user supplied tenant or email.
- Deploy Cloudflare Pages from the canonical `Aaruni-Tech/tools` repository.
