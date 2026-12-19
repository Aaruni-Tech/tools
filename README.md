# Aaruni Tech tools

This is the source of the Aaruni Tech tools monorepo. The first app is the [Teleprompter](https://teleprompter.aarunitech.com/).

## Apps

- `apps/teleprompter` — TXT library, reading mode, pronunciation, and settings

## Run checks

`pnpm test` on the Aaruni compute cluster.

The recording queue (REQ-V3-487) preserves script numbers and recorded status across local storage and cloud sync. The browser and PWA tests cover reload, offline edits, and reopening the synced queue in a second browser context.

## Deploy

`wrangler pages deploy apps/teleprompter --project-name syllovo-teleprompter --branch main --commit-hash <main-sha>`

Apply pending D1 migrations with `wrangler d1 migrations apply aaruni-teleprompter-library --remote` before deploying a build that uses them.

The teleprompter Pages project requires the `LIBRARY_DB` D1 binding and Cloudflare Access for the account owner. Do not create GitHub Actions.
