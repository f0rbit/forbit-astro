import { defineMiddleware } from "astro:middleware";
import { HttpDevpadProvider } from "./providers/devpad";
import { HttpDevtoProvider } from "./providers/devto";
import { HttpMediaTimelineProvider } from "./providers/media-timeline";
import type { CacheCtx } from "./lib/cache";

const NOOP_CTX: CacheCtx = { waitUntil: () => {} };

// `caches.default` is a Workers extension that lib.dom's `CacheStorage` doesn't declare.
function resolve_cache(): Cache | undefined {
	if (typeof caches === "undefined") return undefined;
	return (caches as unknown as { default?: Cache }).default;
}

function resolve_ctx(ctx: CacheCtx | undefined): CacheCtx {
	if (ctx && typeof ctx.waitUntil === "function") {
		return {
			waitUntil: (p) => {
				ctx.waitUntil(p);
			},
		};
	}
	return NOOP_CTX;
}

// eslint-disable-next-line @typescript-eslint/naming-convention -- Astro middleware discovery requires the exact export name `onRequest`
export const onRequest = defineMiddleware(async (context, next) => {
	const env = await import("astro:env/server");
	context.locals.providers = {
		devpad: new HttpDevpadProvider({ base_url: env.DEVPAD_URL, api_key: env.DEVPAD_API_KEY }),
		devto: new HttpDevtoProvider({ apiKey: env.DEVTO_KEY }),
		mediaTimeline: new HttpMediaTimelineProvider({
			base_url: env.DEVPAD_URL,
			api_key: env.DEVPAD_API_KEY,
			profile: env.DEVPAD_MEDIA_PROFILE,
		}),
	};
	context.locals.cache = resolve_cache();
	context.locals.ctx = resolve_ctx(context.locals.cfContext);
	return next();
});
