# Deploy

Pushing to `main` deploys to [forbit.dev](https://forbit.dev) through Cloudflare Workers Builds. Pull requests get a preview URL.

## Releasing

1. `bun run gate` locally.
2. Note the live version id, for [rollback](rollback.md).
3. Merge (`~/.config/opencode/tools/ship <pr#>`).
4. `BASE_URL=https://forbit.dev bun run smoke`.

Smoke checks status and content type for the main pages, a post, a project, the feeds, an OG image and three 404s; that home and timeline show activity; and the gzipped size budgets in `scripts/smoke.ts`. A failed check is retried once after 65 seconds: a cold cache right after a deploy can fail it, and failures are cached for 60. `SMOKE_BUDGET_SCALE=0.01` shrinks every budget, to confirm they can fail. On `localhost` the RSS and sitemap checks are skipped.

## Workers Builds settings

- Worker name: `forbit-astro` (matches `wrangler.jsonc`), production branch `main`.
- Build command: `bun install --frozen-lockfile && bun run check && bun run build`
- Deploy command: `bunx wrangler deploy` (production), `bunx wrangler versions upload` (other branches). The build writes `.wrangler/deploy/config.json`, which points both at the built config.
- Node: pinned in `.node-version`.
- Domain: `forbit.dev`, under Settings -> Domains & Routes.

## Variables and secrets

- Secrets (dashboard): `DEVPAD_API_KEY`, `DEVTO_KEY`.
- Vars (`wrangler.jsonc`): `DEVPAD_URL`, `DEVPAD_MEDIA_PROFILE` and the public `PUBLIC_PULSE_*` analytics settings.

For local use, copy `.dev.vars.example` to `.dev.vars` after installing. Never commit it.

## Deploy hook

Settings -> Builds -> Deploy Hooks -> add `devpad-publish` on `main`, then register its URL as DevPad's blog publish webhook. See [content-publishing.md](content-publishing.md).
