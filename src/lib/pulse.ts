import { trackPage, type PageOptions } from "@f0rbit/pulse-client/page";

type Visit = { url: URL; site: URL | undefined; noindex: boolean };

// Previews, localhost, forks and noindex (404 and failure) pages are not measured.
export const page_config = (config: PageOptions, { url, site, noindex }: Visit): PageOptions | null =>
	!noindex && url.hostname === site?.hostname && config.endpoint && config.project_id && config.ingest_key
		? config
		: null;

// Page.astro sets the config before its module script imports this file.
if (typeof window !== "undefined" && window.__PULSE_CONFIG__) trackPage(window.__PULSE_CONFIG__);
