# AGENTS.md — forbit-astro

Project-specific conventions and gotchas. Stacks on top of the global `AGENTS.md`.

## Verbs

`bun run gate` (typecheck → test → lint → fmt:check → build). Deploy is Workers Builds on push to `main`. Ship with `~/.config/opencode/tools/ship <pr#>`. `bun run smoke` also requires at least one `data-testid="activity-event"` on `/` and `/timeline`, each with an `activity-hash`.

## Styles and shell

- The visual spec is the design record in `.plans/design/site-redesign/`. Dark only (`data-theme="dark"`, `color-scheme: dark`), device fonts, no colours beyond the library tokens.
- `src/styles/base.css` holds the shell and shared classes in `@layer site`, the last layer. Unlayered CSS would beat the library's media queries at every width; if you override a responsive rule, re-declare its variants.
- `@f0rbit/ui` component sources are imported by relative path into `layer(components)` in `base.css` (not public exports until f0rbit/ui#54). Prose CSS is imported only by post and project pages.
- Every route renders through `src/layouts/Page.astro` (`noindex`, `interior` props). Shared pieces: `Header`, `Footer`, `Notice`, `Entry`, `Events`, `Breadcrumb`; failure and 404 copy lives in `src/lib/notices.ts`.
- All dates are UTC (`format_date` in `src/lib/time.ts`; `en-GB` `Intl` spells September "Sept").

## Lint and format

- `@f0rbit/lint` (oxlint + type-aware ESLint + oxfmt; tabs, 120 width). `snake_case` naming; provider interface methods stay camelCase.
- `oxfmt` does not format `.astro`. Typed ESLint never sees `.astro` (no `astro-eslint-parser`); oxlint does lint their frontmatter.
- `oxlintrc_path` in `eslint.config.ts` must point at the canonical `@f0rbit/oxlint-config` export, not `.oxlintrc.json`: any `.astro` `files` pattern in the flat config makes `eslint .` parse Astro files and fail.
- `.claude/**` (nested worktrees) is ignored by oxlint, ESLint and oxfmt; `.plans/**` by oxfmt.
- Every lint disable carries a reason and marks a real pre-existing gap. Fix, don't add one.

## Types and env

- `postinstall` is `wrangler types --include-runtime=false`. With runtime types, Cloudflare's global `interface ImageMetadata` beats astro's and image imports break. `worker-configuration.d.ts` is gitignored, so never run a bare `wrangler types`.
- `src/env.d.ts` therefore imports `Fetcher` and `ExecutionContext` from `@cloudflare/workers-types`; without them they silently become `any` under `skipLibCheck`.
- `.dev.vars` + `postinstall`: any install while `.dev.vars` exists bakes its secret values into `worker-configuration.d.ts`, and `build-data.ts`'s `??` fallback then lints as unnecessary. Install first, or delete it and regenerate.
- `response.json()` returns `any` (lib.dom): annotate `: unknown`.

## Astro 7 toolchain

- `locals.runtime` throws: use `Astro.locals.cfContext` and the global `caches`.
- `astro build` writes `.wrangler/deploy/config.json`, which `wrangler deploy` / `versions upload` / `dev` follow to `dist/server/wrangler.json` (assets `dist/client`). Build first; rebuild after editing `.dev.vars`.
- `public/.assetsignore` keeps Vite's manifest and `.DS_Store` from being served.
- `astro preview` doesn't work with the Cloudflare adapter: build, then `bunx wrangler dev`. Local API keys may be expired; verify real data on the Workers Builds branch preview.
- Solid 2: `jsxImportSource` is `@solidjs/web`; `onMount` is now `onSettled`.

## Pulse analytics

- `PUBLIC_PULSE_*` flows `wrangler.jsonc` vars → `astro.config.mjs` env schema (public-safe `pk_*` defaults) → `Page.astro` → `window.__PULSE_CONFIG__` → `src/lib/pulse.ts`. Not `import.meta.env.PUBLIC_*`: Vite replaces that at build time, so runtime vars never arrive.
- The `define:vars` config script must come before the `import "../lib/pulse"` script, both direct children of `<head>`. Astro emits the processed script in place as a deferred `type="module"`, so config is set first. Don't merge them.
- The `Window` augmentation lives in `src/env.d.ts`.
- `src/lib/build-sha.ts` is the source for `BUILD_SHA` (pulse release) and `BUILD_ID` (cache keys; SHA plus build time, so a same-commit publish hook still flushes).

## What is public, and caching

- **Only the public list loaders decide what is public.** `get_project` / `get_blog_post` search `get_projects` / `get_blog_posts`. Never add a by-name or by-slug upstream fetch: devpad's ignore visibility, draft and archived state. The sitemap (`build-data.ts`) shares `is_public_post`.
- Posts are cached per source (`blog:devto`, `blog:devpad`) and merged outside the cache, so one outage is never stored as a successful partial list.
- A missing detail item is 404 only when its list loaded; an empty list is 503. Both `no-store`. Writing, projects and timeline index pages also 503 on an empty list; home stays 200.
- `src/utils.ts` `TTL_SECONDS` is the single source of TTLs; pass one at every `get_cached` call. Rendered markdown is cached as a string (`blog-html:<group>:<slug>`, `project-html:<id>`). Edge `s-maxage` on pages mirrors these.
- `cached_fetch` stores failures for 60s and never overwrites good data with a failed refresh. It is JSON only; OG images rely on their own `Cache-Control`.

## Upstreams

- dev.to answers 403 without a User-Agent; `src/providers/devto.ts` sends a generic one. Keep it free of site or owner details.
- OG images (`src/lib/og-image.ts`) use a hex palette: workers-og reads neither CSS variables nor `oklch()`.

## Activity (devpad media profile)

- Source: `client.media.profiles.timeline` for `DEVPAD_MEDIA_PROFILE`, using `DEVPAD_API_KEY`. Which repos and PRs are visible is decided in devpad; forbit renders what it returns.
- `src/providers/media-timeline.ts` asks for 365 days, 500 per page, at most 3 pages. A failed first page is an error; a failed later page keeps the earlier ones.
- `to_feed_items` (`src/lib/activity.ts`): commit rows only, newest first, unique by sha. A **merged** PR becomes the row for its merge commit (else its last commit) with `pr_commits`, because devpad moves those commits off the commit groups; on a shared sha the PR row wins. Open or closed PRs produce nothing.
- Counts go through `commit_events`: one per commit, `pr_commits` for a merged PR, never the merge commit on top.
- `fetch_timeline(locals, now_ms)` takes the clock from the caller.
- Bump `@devpad/api` whenever devpad's timeline wire schema changes: the client Zod-parses it, so a mismatch shows as an empty timeline.
