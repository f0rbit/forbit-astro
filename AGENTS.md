# AGENTS.md — forbit-astro

Project-specific conventions and gotchas. Stacks on top of the global `AGENTS.md`.

## Verbs

`bun run gate` (typecheck → test → lint → fmt:check → build). Deploy is Workers Builds on push to `main`. Ship with `~/.config/opencode/tools/ship <pr#>`.

`BASE_URL=<url> bun run smoke` (`scripts/smoke.ts`) checks a deployed site and **enforces page budgets** (gzipped HTML, CSS and JS ceilings, in that script). `/` and `/timeline` need `data-testid="activity-event"` rows: home rows name a repo (`data-repo`), timeline rows link a commit sha (`activity-hash`). A failed check is retried once, after 65 s (upstream failures are cached 60 s). Raise a ceiling only on purpose.

## Styles and shell

- The visual spec is the approved design record, kept locally and not committed. Dark only (`data-theme="dark"`, `color-scheme: dark`), device fonts, no colours beyond the library tokens.
- `src/styles/base.css` holds the shell and shared classes in `@layer site`, the last layer. Unlayered CSS would beat the library's media queries at every width; if you override a responsive rule, re-declare its variants. A page's scoped `<style>` is unlayered too, and needs `:global()` to reach elements a child component renders.
- `.shell` remaps `--space-xl/lg/ml` and `--text-xl` to the compact scale, so use the tokens rather than fixed sizes.
- `@f0rbit/ui` component sources are imported by relative path into `layer(components)`, in `base.css` and `calendar.css` only (not public exports until f0rbit/ui#54). Post and project pages import `src/styles/reading.css` (prose, reading column, end note); no other route loads prose CSS. Rules used by one screen live in that page's `<style>`.
- Every route renders through `src/layouts/Page.astro` (`noindex`, `interior` props). Shared pieces: `Header`, `Footer`, `Notice`, `Entry`, `Breadcrumb`; failure and 404 copy lives in `src/lib/notices.ts`.
- All dates are UTC (`format_date` in `src/lib/time.ts`; `en-GB` `Intl` spells September "Sept").

## Authored content

- Home's "now" line: `src/assets/now.ts`. Hidden when `null`, blank, future-dated or 30 days old (`src/lib/now.ts`).
- Series and related posts: `src/assets/series.ts`, by devpad post slug and project URL name (`Project.project_id`). `post.project_ids` holds `Project.id` instead.

### Adding a drawing for a new post

Optional: a post without one just looks plain. The file name is the only link to the post, so there is no code to change.

1. Get the post's slug, the last part of its URL: `/blog/dev/my-new-post` → `my-new-post`.
2. Read the post, then offer the owner four different ideas (not variations of one), shown on the dark background at 340 px and at 90 px. They pick. Skip this if they supply the drawing.
3. Save it as `src/assets/art/<slug>.svg`, starting from a copy of an existing one:
   - `viewBox="0 0 360 240"`, no `width` or `height`; `currentColor` only; no background, text, scripts, styles or external references; ≤3 KB.
   - Every `id` starts with `<slug>-`, and each `url(#…)` matches.
   - Style: 3-unit contours, 2-unit details, 4-unit emphasis, round joins, construction lines at .32 opacity, hatching as a 7-unit tile rotated 24°, four corner registration crosses.
4. Run `bun test __tests__/unit/art.test.ts`.
5. Commit and push to `main`; the site rebuilds itself.
6. Check the live post, and home if it is the newest: the drawing shows on both. `PostArt.astro` inlines it and hides it from screen readers.

It can be pushed before the post is published (unused until that slug is live) or any time after. If the slug changes, rename the file and its ids.

## Lint and format

- `@f0rbit/lint` (oxlint + type-aware ESLint + oxfmt; tabs, 120 width). `snake_case` naming; provider interface methods stay camelCase.
- `oxfmt` does not format `.astro`. Typed ESLint never sees `.astro` (no `astro-eslint-parser`); oxlint does lint their frontmatter.
- `oxlintrc_path` in `eslint.config.ts` must point at the canonical `@f0rbit/oxlint-config` export, not `.oxlintrc.json`: any `.astro` `files` pattern in the flat config makes `eslint .` parse Astro files and fail.
- `.claude/**` (nested worktrees) is ignored by oxlint, ESLint and oxfmt.
- Every lint disable carries a reason and marks a real pre-existing gap. Fix, don't add one.

## Types and env

- `postinstall` is `wrangler types --include-runtime=false`. With runtime types, Cloudflare's global `interface ImageMetadata` beats astro's and image imports break. `worker-configuration.d.ts` is gitignored, so never run a bare `wrangler types`.
- `src/env.d.ts` therefore imports `Fetcher` and `ExecutionContext` from `@cloudflare/workers-types`; without them they silently become `any` under `skipLibCheck`.
- `.dev.vars` + `postinstall`: any install while `.dev.vars` exists bakes its secret values into `worker-configuration.d.ts`. Install first, or delete it and regenerate.
- `response.json()` returns `any` (lib.dom): annotate `: unknown`.

## Astro 7 toolchain

- `locals.runtime` throws: use `Astro.locals.cfContext` and the global `caches`.
- `astro build` writes `.wrangler/deploy/config.json`, which `wrangler deploy` / `versions upload` / `dev` follow to `dist/server/wrangler.json` (assets `dist/client`). Build first; rebuild after editing `.dev.vars`.
- `public/.assetsignore` keeps Vite's manifest and `.DS_Store` from being served.
- `astro preview` doesn't work with the Cloudflare adapter: build, then `bunx wrangler dev`. Local API keys may be expired; verify real data on the Workers Builds branch preview.
- Solid 2: `jsxImportSource` is `@solidjs/web`; `onMount` is now `onSettled`.

## Pulse analytics

- `PUBLIC_PULSE_*` flows `wrangler.jsonc` vars → `astro.config.mjs` env schema (no default for the `pk_*` key: it lives only in `wrangler.jsonc`) → `Page.astro` → `window.__PULSE_CONFIG__` → `src/lib/pulse.ts`. Not `import.meta.env.PUBLIC_*`: Vite replaces that at build time, so runtime vars never arrive.
- It runs only on the `site` host and never on `noindex` pages (`page_config`); elsewhere neither script is emitted.
- The `define:vars` config script must come before the `import "../lib/pulse"` script, both direct children of `<head>`. Astro emits the processed script in place as a deferred `type="module"` (inlined, so it counts as HTML in the budgets), so config is set first. Don't merge them.
- Visiting any measured page with `#pulse-ignore` stops counting in that browser; `#pulse-count` resumes. Do Not Track and Global Privacy Control are respected.
- `src/lib/build-sha.ts` is the source for `BUILD_SHA` (pulse release) and `BUILD_ID` (cache keys; SHA plus build time, so a same-commit publish hook still flushes).

## What is public, and caching

- **Only the public list loaders decide what is public.** Detail pages and OG images use `find_public` over `load_projects` / `load_post_group`. Never add a by-name or by-slug upstream fetch: devpad's ignore visibility, draft and archived state. RSS and the sitemap (`src/lib/feeds.ts`) use the same loaders.
- Posts are cached per source (`blog:devto`, `blog:devpad`) and merged outside the cache, so one outage is never stored as a successful partial list.
- `ok` and empty is "nothing there" (200); `err` is "couldn't load" (503, `no-store`; home stays 200). A missing detail item is 404 only when its source loaded. OG routes follow the same rule.
- `src/utils.ts` `TTL_SECONDS` is the single source of data TTLs. Rendered markdown is cached as a string (`blog-html:<group>:<slug>`, `project-html:<id>`). Data pages and feeds set their header with `cache_control` (`src/lib/http.ts`): partial data gets `s-maxage=60`, failures `no-store`.
- `cached_fetch` keeps successes 24h: fresh to the TTL, stale-while-revalidate to twice it, then it awaits a refresh. Failures are stored 60s and never overwrite good data. A failed refresh of a stored copy leaves a separate 60s marker, so the copy is served without calling upstream. It is JSON only; OG images rely on their own `Cache-Control`.
- `/rss.xml` and `/sitemap-index.xml` (a plain URL list at the old address) are 503 unless their lists are complete. `src/lib/xml.ts` builds and escapes them.
- RSS renders posts itself and is cached whole under `rss`; don't route it through the per-post HTML cache (Workers Free allows 50 subrequests).
- In-memory provider fakes live under `__tests__/`, not `src/`.
- `workers-og`'s `ImageResponse` in `bun test` returns 200, then fails asynchronously: tests pass `item_response` a stand-in renderer, and smoke checks the real PNG.

## Upstreams

- dev.to answers 403 without a User-Agent; `src/providers/devto.ts` sends a generic one. Keep it free of site or owner details.
- OG images (`src/lib/og-image.ts`) use a hex palette: workers-og reads neither CSS variables nor `oklch()`.

## Activity (devpad media profile)

- Source: `client.media.profiles.timeline` for `DEVPAD_MEDIA_PROFILE`, using `DEVPAD_API_KEY`. Which repos and PRs are visible is decided in devpad; forbit renders what it returns.
- `src/providers/media-timeline.ts` asks for 365 days, 500 per page, at most 3 pages (`load_activity`: home and project pages). A failed first page is an error; a failed later page keeps the earlier ones. That, or hitting the cap, gives `complete: false` with `reaches` as the oldest date read.
- `/timeline` renders all history (`load_history`, cache key `history`): no `since`, no `limit` (devpad rebuilds the timeline for every page), 20 s timeout, cursor followed with a 40-page safety stop. Rows are static HTML in the library's `Timeline` (`DayTimeline.tsx`, no client directive). It has no HTML budget: the owner asked for everything on one page, however slow.
- `to_feed_items` (`src/lib/activity.ts`): commit rows only, newest first, unique by sha. A **merged** PR becomes the row for its merge commit (else its last commit) with `pr`, because devpad moves those commits off the commit groups; on a shared sha the PR row wins. Open or closed PRs produce nothing there.
- `to_history` (`/timeline` only, by the owner's "absolutely everything") adds each merged PR's commit messages; the commits of open and closed-unmerged PRs as ordinary counted rows, unique by sha and dated by the PR (devpad sends no commit date with them); one uncounted row for an unmerged PR with no commit data; and uncounted posts and comments.
- Counts go through `commit_events`: one per commit, `pr.commits` for a merged PR, never the merge commit on top.
- Activity functions are pure and UTC: the caller passes the clock (`now_ms`, or `today` as `utc_day(now)`).
- Bump `@devpad/api` whenever devpad's timeline wire schema changes: the client Zod-parses it, so a mismatch shows as an empty timeline.
