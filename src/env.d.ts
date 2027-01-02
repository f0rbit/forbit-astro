/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

// `worker-configuration.d.ts` is generated with `wrangler types --include-runtime=false`, so the
// Workers runtime globals it would otherwise emit (including a global `interface ImageMetadata`
// that collides with astro's own global `ImageMetadata`) are not in the program. `Fetcher` (generated
// env interface) and `ExecutionContext` (adapter's `Runtime`) are the only runtime types referenced,
// so pull just those in via scoped imports instead of the whole global block. See AGENTS.md.
type Fetcher = import("@cloudflare/workers-types").Fetcher;
type ExecutionContext = import("@cloudflare/workers-types").ExecutionContext;

declare namespace App {
	interface Locals {
		cfContext: import("@astrojs/cloudflare").Runtime["cfContext"];
		providers: import("./providers/types").AppProviders;
		cache: Cache | undefined;
		ctx: import("./lib/cache").CacheCtx;
	}
}

interface ImportMetaEnv {
	readonly BUILD_SHA: string;
	readonly BUILD_ID: string;
}

// Set by Page.astro for src/lib/pulse.ts.
interface Window {
	__PULSE_CONFIG__?: import("@f0rbit/pulse-client/page").PageOptions;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
