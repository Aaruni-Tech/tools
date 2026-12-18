# Aaruni Tech tools

This is the source of the Aaruni Tech tools monorepo. The first app is the [Teleprompter](https://teleprompter.aarunitech.com/).

## Apps

- `apps/teleprompter` — TXT library, reading mode, pronunciation, and settings

## Run checks

`pnpm test` on the Aaruni compute cluster.

## Deploy

`wrangler pages deploy apps/teleprompter --project-name syllovo-teleprompter --branch main --commit-hash <main-sha>`

The teleprompter Pages project requires the `LIBRARY_DB` D1 binding and Cloudflare Access for the account owner. Do not create GitHub Actions.
