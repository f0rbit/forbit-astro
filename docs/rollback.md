# Rollback

## Before a release

Note the live version id:

```sh
bunx wrangler deployments list --name forbit-astro
```

## Bad code in production

1. Roll the Worker back:

   ```sh
   bunx wrangler rollback <version-id> --name forbit-astro
   ```

   Or use the dashboard: Worker -> Deployments -> the previous version -> roll back.

2. Revert the bad commit on `main`. Until then, the next push or publish hook rebuilds `main` and ships it again.
3. `BASE_URL=https://forbit.dev bun run smoke`. An older version may fail checks added after it.

## Upstream outage

No rollback needed. When DevPad or dev.to fails, the cache serves the last good copy for up to 24 hours. A page with no copy says it couldn't load and answers 503 (home stays 200).

## Logs

`bunx wrangler tail forbit-astro`, or the Worker's observability tab.
