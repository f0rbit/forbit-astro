# forbit.dev

My personal site: writing, projects and a commit timeline. Astro 7 (server-rendered) with Solid 2 and [`@f0rbit/ui`](https://github.com/f0rbit/ui), on Cloudflare Workers.

Posts come from DevPad and dev.to, projects and activity from DevPad. Experience, the "now" line and post series are authored in `src/assets/`.

## Development

Needs `bun` and the Node version in `.node-version`. Install before creating `.dev.vars` (see `AGENTS.md`, "Types and env").

```sh
bun install
cp .dev.vars.example .dev.vars   # then fill in the keys
```

| Command                        | Action                                      |
| ------------------------------ | ------------------------------------------- |
| `bun run dev`                  | Dev server                                  |
| `bun run build`                | Production build                            |
| `bun run dev:cf`               | Run the built Worker with `wrangler dev`    |
| `bun run gate`                 | Typecheck, tests, lint, format check, build |
| `BASE_URL=<url> bun run smoke` | Check a deployed site, including budgets    |

## Docs

- [Deploy](docs/deploy.md)
- [Publishing content](docs/content-publishing.md)
- [Rollback](docs/rollback.md)
