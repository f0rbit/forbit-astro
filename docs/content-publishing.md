# Publishing content

## A new post

1. Publish the post in DevPad (`status: published`), or on dev.to.
2. DevPad's publish webhook calls the Workers Builds Deploy Hook (setup: [deploy.md](deploy.md), "Deploy hook"). dev.to has no hook here.
3. Workers Builds rebuilds `main`. Cache keys include `BUILD_ID` (commit SHA plus build time), so the new build reads nothing the old one cached, even for the same commit.

With the hook, the post appears once the build finishes. To force a refresh, trigger the Deploy Hook again from the dashboard; no commit needed.

Without a rebuild, the caches expire on their own. Times are in `src/utils.ts` (`TTL_SECONDS`); posts are fresh for 30 minutes and served stale while revalidating for another 30.

## A drawing for a post

Optional: add `src/assets/art/<slug>.svg`, then commit and push. It shows on the post, and on the home page while that post is the newest. Posts without one just look plain. Use a `360×240` viewBox, `currentColor` only, the line weights, hatching and registration marks of the existing drawings, ids prefixed with the slug, and at most 3 KB. The site hides it from screen readers.

## RSS delay

`/rss.xml` is cached as a whole for 30 minutes, on top of the 30-minute post cache it is built from. Without a rebuild a new post can take an hour or more to show in the feed. Feed readers add their own polling interval. The response also sends `s-maxage=1800, stale-while-revalidate=86400`, which any shared cache in front of the Worker may honour.

If either post source is down, the feed answers 503 instead of dropping posts.

## The "now" line

Edit `src/assets/now.ts`, then commit and push:

```ts
export const now: Now | null = { date: "2026-01-31", text: "One sentence about what I'm doing." };
```

`date` is the day you wrote it (UTC, `YYYY-MM-DD`). The line hides itself after 30 days, and also if the date is in the future or the text is blank. `null` hides it.

## Series and related posts

Edit `src/assets/series.ts`, then commit and push. Posts are named by DevPad slug and projects by the name in their URL (`/projects/<name>`).

- `SERIES`: an ordered list of parts. It gives each post previous and next links and a parts list.
- `RELATED`: post slug to project. The post shows under the project but is not part of a series.

Posts that carry project ids in DevPad are linked without an entry here.
