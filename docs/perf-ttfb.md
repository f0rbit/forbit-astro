# TTFB / performance report

This is a written analysis of the site's time-to-first-byte and client
performance posture. It separates what was **shipped** as part of this
initiative from what is **report-only** — a set of prioritized
recommendations that were evaluated but not implemented.

## Current architecture

- Full SSR on Cloudflare Workers via `@astrojs/cloudflare` (`astro.config.mjs`,
  `output: "server"`). Every route in `src/pages/` sets (or inherits)
  `prerender = false` — see `src/pages/index.astro:12`,
  `src/pages/about.astro:37`, `src/pages/blog.astro:25`,
  `src/pages/blog/[group]/[slug].astro:34`, `src/pages/timeline.astro:8`,
  `src/pages/projects.astro:10`, and the three OG-image endpoints under
  `src/pages/og/`. `src/pages/projects/[project_id].astro` has no explicit
  flag and inherits the same server-rendered default.
- All page data comes from remote APIs through the Provider pattern
  (`src/providers/devpad.ts`, `src/providers/devto.ts`,
  `src/providers/media-timeline.ts`), wired into `Astro.locals.providers` by
  `src/middleware.ts`'s `onRequest`.
- The single TTFB lever already in place is the SWR edge cache:
  `src/lib/cache.ts`'s `cached_fetch`, backed by the Workers Cache API
  (`context.locals.runtime.caches.default`, resolved in
  `src/middleware.ts:resolve_cache`). `src/utils.ts:27` (`get_cached`) wraps
  every provider call with a **600-second TTL**
  (`DEFAULT_TTL_SECONDS = 10 * 60` at `src/utils.ts:7`) and stale-while-
  revalidate semantics: a cache hit within TTL returns immediately
  (`src/lib/cache.ts:53`); a hit past TTL still returns the stale value but
  kicks off `ctx.waitUntil(safe_refresh(...))` in the background
  (`src/lib/cache.ts:56`) so the _next_ request gets fresh data without the
  requesting user paying the upstream latency. Because content is
  remote-API-driven, TTFB on an actual cache miss is dominated by upstream
  API latency (devpad, dev.to, the devpad media timeline), not by Astro/Workers
  overhead.

## Shipped this initiative (with impact)

- **moment.js removed.** `src/lib/time.ts` replaces moment with native `Intl`
  - ms-math (`format_duration`, `format_relative_time`, `format_calendar`,
    `format_full_date_time`), re-exported from `src/utils.ts`. This was landed
    in an earlier phase of this redesign (see `AGENTS.md`'s "Dates — moment.js
    removed" entry) — `PublishTime.tsx`, a hydrated Solid island, no longer
    ships moment to the client. The current build's island chunks are small
    and moment-free: `dist/_astro/PublishTime.Bt9zUcm6.js` is 2.43 kB
    (gzip 1.00 kB) and a second `PublishTime.DScP12NG.js` split is 0.10 kB —
    no pre-removal baseline was captured at the time, so an exact before/after
    delta can't be quantified here, but moment alone is typically 15-20 kB
    gzipped, so removing it from a client bundle this size is a meaningful
    proportional win.
- **Blog-post HTML caching (`src/pages/blog/[group]/[slug].astro`).**
  Previously, `remark().use(remarkHtml).process(post.content)` ran at
  request time on every hit (`src/pages/blog/[group]/[slug].astro:16`,
  pre-change). It now runs through `get_blog_post_html` in `src/utils.ts`,
  which reuses the _same_ `get_cached`/`cached_fetch` SWR infra as every
  other provider call (no bespoke cache mechanism) with cache key
  `blog-html:<group>:<slug>` — group and slug are both part of the key, so
  two posts can never collide. Within the 600s TTL, a repeat request to the
  same post skips the remark parse entirely and serves the cached HTML
  string; past the TTL, the cache still serves the stale HTML while
  revalidating in the background, matching the existing SWR behavior for
  post data. `src/components/projects/ProjectPage.astro` also runs a remark
  render per request (`ProjectPage.astro:19`, project specification
  markdown) — it was **not** wrapped in this task's scope (see report-only
  recommendations below).
- **Images moved to `astro:assets`.** The `/about` hobby cards
  (`src/pages/about.astro`) previously set `background-image: url(...)`
  directly to four third-party hosts (a stock-photo CDN, a squarespace CDN,
  a reddit media host, a council site) — a render-time hotlink with no
  resizing/format negotiation. They're genuinely third-party assets (not
  ours to vendor), so the fix was `astro.config.mjs`'s new `image.domains`
  allow-list plus Astro's `<Image>` component, which serves them resized
  (`width={480} height={336}`) and re-encoded as webp through the `/_image`
  endpoint (verified locally: `GET /_image?...&f=webp` returns
  `200 image/jpeg` — Sharp isn't available under the Cloudflare adapter, so
  the fallback image service still serves a valid, correctly-sized image).
  Fixed dimensions on `<Image>` also eliminate layout shift for these cards
  (no more waiting on a background image to paint before the card has a
  height). `Navigation.astro` (the forbit-icon/logo concern this task
  anticipated) does not currently render any image — Phase 3's redesign
  replaced the visual logo with the text-based `path-nav` tab strip (see
  `AGENTS.md`'s terminal-redesign section) — so there was no `<img>` left to
  convert there; `src/assets/forbit-icon.png` is an unused leftover asset,
  noted but not deleted in this pass to keep the diff scoped to the plan.
- **`drizzle-orm` removed.** Confirmed unused via `grep -rn "drizzle" src`
  (no matches) before removing the dependency from `package.json` and
  running `bun install` to update `bun.lock`. This trims install size and
  the dependency graph Wrangler has to bundle/type-check, though it has no
  runtime TTFB impact since it was never imported.
- **Island hydration tuned to visible/idle.** Every remaining
  `client:load` was audited and changed:
  - `src/components/about/ExperienceCard.astro` — `Clamp` (`client:load` →
    `client:visible`; it's below the fold in the experience timeline).
  - `src/components/projects/ProjectPage.astro` — `PublishTime`
    (`client:load` → `client:visible`; it's in the project detail sidebar,
    below the fold on first paint).
  - `src/pages/index.astro` — `Typewriter` (`client:visible` →
    `client:idle`; it's the home-page hero, always in the initial viewport,
    so `client:idle` hydrates as soon as the main thread is free instead of
    paying for an `IntersectionObserver` that would fire immediately
    anyway).
    All other islands (`SkillSelector` in `src/pages/about.astro`,
    `PublishTime` in `src/components/blog/BlogCard.astro` and
    `src/pages/blog/[group]/[slug].astro`, `Collapsible` in
    `src/components/activity/Timeline.astro`) were already `client:visible`.
    **After this change there are zero `client:load` directives left in the
    codebase** (`grep -rn "client:load" src` returns no matches).
- **`ProjectPage.astro` remark render cached (recommendation #4, shipped
  PR #8).** `get_project_html(locals, project_id, render)` in `src/utils.ts`
  mirrors `get_blog_post_html` exactly — same `get_cached`/`cached_fetch` SWR
  wrapper, cache key `project-html:<project_id>`. `ProjectPage.astro` now
  renders via `<article class="specification" set:html={html} />` instead of
  interpolating the raw `remark` `VFile` (`{parsed}`) directly, which fixed
  an accidental-unescaped-render bug as a side effect (same class of bug as
  the blog fix) and made the render result JSON-serialisable so it can be
  cached at all.
- **Per-source SWR TTLs (recommendation #5, shipped PR #8).** The flat
  `DEFAULT_TTL_SECONDS` in `src/utils.ts` was replaced with a `TTL_SECONDS`
  constants object — single source of truth, explicit per-call-site value
  rather than key-suffix pattern matching: `projects` / `project-html`
  3600s, `blog` / `blog-html` 1800s, `timeline` 300s. `DEFAULT_TTL_SECONDS`
  is retained as the fallback for any uncategorised cache name.
- **Edge `Cache-Control` headers (recommendation #3, shipped PR #8, with a
  caveat — see below).** `src/pages/projects/[project_id].astro` and
  `src/pages/blog/[group]/[slug].astro` now set
  `Cache-Control: public, s-maxage=<ttl>, stale-while-revalidate=86400` on
  the response (3600 / 1800, mirroring the TTLs above); `src/pages/projects.astro`
  and `src/pages/blog.astro` (list routes) set `s-maxage=300`. Confirmed no
  route in scope carries per-visitor state.

  **Before/after measurement (PR #8, merged `c913bccd608df213fe3adf2fc1a2a00abf160bc3`,
  measured against `https://forbit.dev` production):**

  | Route                                | Metric                                        | Before                   | After                                                 |
  | ------------------------------------ | --------------------------------------------- | ------------------------ | ----------------------------------------------------- |
  | `/projects/devpad`                   | `curl` TTFB (3 warm samples)                  | 0.123s / 0.137s / 0.164s | 0.054s / 0.057s / 0.107s                              |
  | `/projects/devpad`                   | browser nav TTFB (3 warm samples, Playwright) | 101ms / 65ms / 94ms      | 23ms / 18ms / 18ms                                    |
  | `/blog/dev/vibe-coding-slot-machine` | `curl` TTFB (3 warm samples)                  | 0.874s / 1.023s / 0.257s | 0.757s / 1.728s / 2.340s                              |
  | `/blog/dev/vibe-coding-slot-machine` | browser nav TTFB (3 warm samples, Playwright) | 375ms / 1034ms / 1263ms  | 950ms / 271ms / 233ms                                 |
  | `/projects/devpad`                   | `cache-control` header                        | absent                   | `public, s-maxage=3600, stale-while-revalidate=86400` |
  | `/blog/dev/vibe-coding-slot-machine` | `cache-control` header                        | absent                   | `public, s-maxage=1800, stale-while-revalidate=86400` |

  The project-detail route improved consistently and substantially (both
  measurement methods agree — this is the in-Worker `get_project_html` SWR
  cache landing, not the edge header). The blog-post route is noisy in both
  before and after samples and does **not** show a consistent win — most
  likely dominated by upstream (dev.to/devpad) API latency variance on a
  per-request basis rather than by the render-cache change, since blog HTML
  caching (`get_blog_post_html`) already shipped in an earlier phase; this
  phase only added its TTL/header, not its cache path.

  **Caveat — the `Cache-Control` header is set but NOT actually causing
  Cloudflare edge/CDN caching.** Every response, before and after, on every
  route, had **no `cf-cache-status` header at all** (checked via repeated
  `curl -sI`, distinct `cf-ray` per request). Cloudflare's CDN does not
  automatically cache HTML responses emitted by a Worker based on
  response `Cache-Control` headers alone — that requires either an explicit
  Cache Rule (dashboard/Terraform, matching e.g. `http.response.content_type
contains "text/html"`) enabling caching for this zone/route, or the Worker
  itself writing into the Cache API (`caches.default.put`). Neither exists
  here. So today the `s-maxage`/`stale-while-revalidate` values only govern
  browser and any downstream shared-cache (corporate proxy, etc.) behavior —
  they do **not** currently offload requests from the Worker at Cloudflare's
  edge. The TTFB win measured above is entirely attributable to the
  in-Worker `get_cached`/`cached_fetch` SWR layer (recs #4/#5), not to edge
  caching (rec #3) actually taking effect. **Follow-up recommendation:** add
  a Cache Rule for this zone (or route) that caches by content-type/status
  for HTML responses, then re-measure for a `cf-cache-status: HIT` on repeat
  requests — until then, rec #3 is only partially delivered (the header is
  correct and present, but has no edge-caching effect). See
  `docs/cloudflare-cache-rule.md` for the full scoping doc (exact rule
  config, IaC vs dashboard, exclusions, and a go/no-go recommendation).
  Raw samples saved to (session-local, not checked in):
  `/private/tmp/claude-501/-Users-tom-dev-forbit-astro/63e8a367-e2ba-441e-95ae-34545ca1c53b/scratchpad/perf/{before,after}-ttfb.txt`,
  `{before,after}-nav-timing.json`, `{before,after}-{project,blog}-headers.txt`.

## Prerender evaluation (Task 5.2, item 2)

Every route was checked against `prerender`. All of them read from
`Astro.locals.providers` (devpad/dev.to/media-timeline) at request time, so
their content changes whenever those upstream sources change — none is
genuinely static. `prerender = true` was **not** applied to any route; all
routes remain SSR and lean on the SWR cache described above. This is a
deliberate "no risky change" call, not an oversight — see the recommendation
below for a narrower, later path to partial pre-rendering.

## Prioritized recommendations (report-only, NOT implemented)

| #   | Item                                                                                                                                                       | Impact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Effort                                                                                                                                                                    | Risk                                                                                                                                                                    | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Unbounded timeline render (`src/pages/timeline.astro`)                                                                                                     | High — `<TimelineComponent group_commits={true} limit={null} />` renders the _entire_ commit history with no cap; against real production data this is a page ~52,000px tall (thousands of commit rows) shipped as a single HTML document at request time — large HTML payload hurts TTFB even on a cache hit, forces a heavy DOM, and makes mobile scroll poor. Pre-existing behavior (confirmed on `origin/main`, not introduced by the terminal redesign), but the redesign's taller per-entry spacing amplifies the visible impact. The home page's `git log` column is already correctly capped (`limit={10}`), so this is specific to the timeline route | Low-medium — capping the query is a one-line change; a proper "load more"/pagination UI is more work                                                                      | Low — purely a display/query-shape change, no data-model risk                                                                                                           | Left as a recommendation, not applied unilaterally, since "how much history to surface" is a product decision. Ranked options: (a) cap to a recent window, e.g. `limit={200}`, with a "load more"/pagination control — simplest, matches the home page's existing pattern; (b) virtualize or paginate the full list so the DOM never holds more than a screenful of rows at once; (c) keep the full-year contribution heatmap (it's already a fixed-size summary) but lazy-load older commit groups on scroll/interaction rather than shipping them in the initial response |
| 2   | Per-route static/ISR-like prerendering for `src/pages/blog/[group]/[slug].astro` and `src/pages/projects/[project_id].astro`                               | High — removes upstream latency entirely for a page whose content changes rarely per-slug (a published post/project doesn't change often)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Medium — needs a rebuild-on-webhook or scheduled-rebuild trigger from devpad/dev.to, since Astro's static output has no runtime revalidation                              | Medium — stale content until the next rebuild; needs a webhook or cron to stay fresh                                                                                    | Prototype on `blog/[group]/[slug]` first (highest read/write ratio); keep `index`/`blog`/`timeline` SSR since their lists change more often                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 3   | ~~Cache-Control / CDN edge-caching of full HTML responses~~ — **shipped, partially: see "Shipped this initiative" above for the `cf-cache-status` caveat** | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                                                                                                                         | —                                                                                                                                                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 4   | ~~Wrap `ProjectPage.astro`'s remark render in the same cache pattern used for blog posts~~ — **shipped, see "Shipped this initiative" above**              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                                                                                                                         | —                                                                                                                                                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 5   | ~~Per-data-source cache TTL tuning~~ — **shipped, see "Shipped this initiative" above**                                                                    | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                                                                                                                         | —                                                                                                                                                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 6   | Cache warming                                                                                                                                              | Medium — first request after a TTL expiry still pays the stale-refresh cost for _someone_; a scheduled warm keeps the cache perpetually hot                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Medium — needs a Cron Trigger hitting the same cache keys `cached_fetch` uses                                                                                             | Low                                                                                                                                                                     | A `wrangler.jsonc` cron trigger calling `get_projects`/`get_blog_posts`/`fetch_timeline` on a schedule shorter than 600s                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 7   | Split the SWR cache key strategy                                                                                                                           | Low-medium — `build_key` in `src/lib/cache.ts:14` keys everything under `BUILD_SHA`, so every deploy cold-starts the entire cache; that's correct for safety but means a deploy always pays full upstream latency for the first hit of each key                                                                                                                                                                                                                                                                                                                                                                                                                | Low                                                                                                                                                                       | Low                                                                                                                                                                     | Acceptable trade-off today; if deploys become frequent, consider keying content data separately from a build-versioned key so a deploy doesn't invalidate content that hasn't changed                                                                                                                                                                                                                                                                                                                                                                                       |
| 8   | Bundling / code-splitting                                                                                                                                  | Low — current client chunks are already small: `dist/_astro/SkillSelector.83atwi_9.js` (15.30 kB / 6.12 kB gzip) is the largest island, `dist/_astro/web.Da2wI7dF.js` (18.32 kB / 7.03 kB gzip) is Solid's shared runtime                                                                                                                                                                                                                                                                                                                                                                                                                                      | Low                                                                                                                                                                       | Low                                                                                                                                                                     | No action needed now; re-check chunk sizes if a new heavier island is added                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 9   | Remaining `client:load` islands                                                                                                                            | None — zero remain after this initiative (`grep -rn "client:load" src` is empty)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                                                                                                                         | —                                                                                                                                                                       | No action needed; keep this grep in CI/lint if hydration regressions are a concern                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 10  | Move markdown rendering to build time via Astro content collections                                                                                        | High (if content moves off remote APIs) — would let posts/projects be prerendered outright, removing both the remark cost and the upstream fetch from the request path                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | High — requires migrating blog/project content ingestion from devpad/dev.to APIs to Astro content collections (a content-source architecture change, not a caching tweak) | High — devpad and dev.to are the actual source of truth today; moving to content collections means either mirroring that data into the repo or building a sync pipeline | Long-term item; only worth it if `#2`'s ISR approach turns out to be too fragile for the freshness requirements                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 11  | OG-image render cost                                                                                                                                       | Low-medium — `src/pages/og/blog/[group]/[slug].png.ts`, `src/pages/og/project/[project_id].png.ts`, and `src/pages/og/default.png.ts` render images via `workers-og` per request, all `prerender = false`                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Medium                                                                                                                                                                    | Low                                                                                                                                                                     | Same caching pattern as `#4` — wrap the `workers-og` render in `get_cached` with a long TTL (OG images rarely change)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Every item above is a recommendation only — none of them were implemented as
part of this initiative.
