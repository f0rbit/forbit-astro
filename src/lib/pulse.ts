/**
 * Pulse analytics for the browser: a page view plus uncaught errors and rejections.
 *
 * Page.astro reads the astro:env server fields (backed by wrangler.jsonc vars) and sets
 * `window.__PULSE_CONFIG__` before this module is imported. Importing it starts pulse;
 * without config, or during SSR, it does nothing.
 */

import { createPulse, type Pulse } from "@f0rbit/pulse-client";

type PulseConfig = {
	endpoint?: string;
	project_id?: string;
	ingest_key?: string;
	release?: string;
};

export type { PulseConfig };

const install_browser_handlers = (p: Pulse): void => {
	window.addEventListener("error", (e: ErrorEvent) => {
		p.captureError(e.error ?? new Error(e.message), {
			source: "window.onerror",
			filename: e.filename,
			lineno: e.lineno,
			colno: e.colno,
		});
	});
	window.addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => {
		p.captureError(e.reason ?? new Error("unhandledrejection"), {
			source: "unhandledrejection",
		});
	});
};

const start = (): void => {
	const { endpoint, project_id, ingest_key, release } = window.__PULSE_CONFIG__ ?? {};
	if (!endpoint || !project_id || !ingest_key) return;
	install_browser_handlers(createPulse({ project_id, ingest_key, endpoint, auto_pageview: true, release }));
};

if (typeof window !== "undefined") start();
