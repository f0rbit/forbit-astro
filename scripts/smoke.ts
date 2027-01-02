#!/usr/bin/env bun

/** Ceilings in KB (1024 bytes). All are gzipped except `raw`. */
type Budget = Partial<Record<"html" | "raw" | "css" | "js", number>>;

type Check = {
	path: string;
	status: number;
	type: string;
	/** Substring the response body must contain. */
	includes?: string;
	/** Body-level assertion; returns a failure note, or undefined when the body is fine. */
	inspect?: (body: string) => string | undefined;
	budget?: Budget;
	skip_local?: boolean;
};

type Asset = { path: string; text: string; imports: string[] };

type Outcome = { status: number; notes: string[]; sizes: string };

// Upstream failures are cached for 60 s, so a sooner retry would only read the same failure back.
const RETRY_MS = 65_000;

// CSS is 9 KB shared, +2 for prose and +3 for the calendar and timeline. JS counts script files
// only: Astro inlines the pulse script, so that is in the HTML. The calendar adds 40. /timeline has no HTML ceiling: it renders all history on purpose.
const PAGE: Budget = { css: 9, js: 1.5 };
const READING: Budget = { css: 11, js: 1.5 };
const TIMELINE: Budget = { css: 12, js: 41.5 };

// The only host that is measured.
const SITE_HOST = "forbit.dev";

// Far fewer than all history holds: fewer means it was cut short.
const TIMELINE_MIN_ROWS = 500;

// Fallback when the sitemap can't name a post: the first part of a finished series.
const STABLE_POST = "/blog/dev/devpad-redesign-1";

// Each rendered activity row carries this attribute.
const ACTIVITY_EVENT = 'data-testid="activity-event"';

// A row without its link is a bare title: the merged-PR regression that rendered "<title>" alone.
// Home rows link to projects, so they name a repo; timeline rows link a commit sha.
const rows_match = (pattern: RegExp, what: string) => (body: string) => {
	const rows = body.split(ACTIVITY_EVENT).slice(1);
	const bare = rows.filter((row) => !pattern.test(row.slice(0, row.indexOf("</a>"))));
	return bare.length ? `${bare.length.toString()}/${rows.length.toString()} activity rows lack a ${what}` : undefined;
};

const HOME_ROW = /data-repo="[^"/]+\/[^"]+"/;
const TIMELINE_ROW = /href="https:\/\/github\.com\/[^"]+"[\s\S]*activity-hash[^>]*>\s*[0-9a-f]{7}\s*</;

const whole_timeline = (body: string): string | undefined => {
	const rows = body.split(ACTIVITY_EVENT).length - 1;
	if (rows < TIMELINE_MIN_ROWS) return `${rows.toString()} activity rows, want ${TIMELINE_MIN_ROWS.toString()}`;
	if (!/class="(?:[^"]* )?timeline(?: [^"]*)?"/.test(body)) return "no .timeline list";
	return rows_match(TIMELINE_ROW, "sha link")(body);
};

const has_post_urls = (body: string) =>
	/<loc>[^<]*\/blog\/[^/<]+\/[^/<]+<\/loc>/.test(body) ? undefined : "no post URLs";

const pulse_config = (expected: boolean) => (body: string) => {
	if (body.includes("__PULSE_CONFIG__") === expected) return undefined;
	return expected ? "no Pulse config" : "unexpected Pulse config";
};

const every =
	(...inspectors: ((body: string) => string | undefined)[]) =>
	(body: string) =>
		inspectors.map((inspect) => inspect(body)).find((note) => note !== undefined);

const checks_for = (post: string, measured: boolean): Check[] => [
	{
		path: "/",
		status: 200,
		type: "text/html",
		includes: ACTIVITY_EVENT,
		inspect: every(rows_match(HOME_ROW, "repo"), pulse_config(measured)),
		budget: { ...PAGE, html: 6 },
	},
	{ path: "/blog", status: 200, type: "text/html", budget: { ...PAGE, html: 6 } },
	{ path: "/projects", status: 200, type: "text/html", budget: { ...PAGE, html: 8 } },
	{ path: "/about", status: 200, type: "text/html", budget: { ...PAGE, html: 9 } },
	{
		path: "/timeline",
		status: 200,
		type: "text/html",
		includes: ACTIVITY_EVENT,
		inspect: whole_timeline,
		budget: TIMELINE,
	},
	{ path: post, status: 200, type: "text/html", budget: READING },
	{ path: "/projects/devpad", status: 200, type: "text/html", budget: { ...READING, html: 14 } },
	{ path: "/blog/dev/smoke-missing-post", status: 404, type: "text/html" },
	{ path: "/projects/smoke-missing-project", status: 404, type: "text/html" },
	{ path: "/smoke-missing-page", status: 404, type: "text/html", inspect: pulse_config(false) },
	{ path: "/og/default.png", status: 200, type: "image/png" },
	{ path: "/rss.xml", status: 200, type: "application/rss+xml", includes: "<item>", skip_local: true },
	{ path: "/sitemap-index.xml", status: 200, type: "application/xml", inspect: has_post_urls, skip_local: true },
];

const gzip_kb = (text: string): number => (text ? Bun.gzipSync(new TextEncoder().encode(text)).byteLength / 1024 : 0);

const captures = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((match) => match[1]);

async function load_asset(url: URL): Promise<Asset> {
	const response = await fetch(url);
	if (!response.ok) return Promise.reject(new Error(`asset ${url.pathname} answered ${response.status.toString()}`));
	const text = await response.text();
	const specifiers = url.pathname.endsWith(".js")
		? captures(text, /(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}\/[^"']+\.js)["']/g)
		: [];
	return { path: url.href, text, imports: specifiers.map((specifier) => new URL(specifier, url).href) };
}

// Follows static and dynamic imports, so an island is charged for its runtime too.
async function load_assets(pending: string[], done: Asset[] = []): Promise<Asset[]> {
	const fresh = [...new Set(pending)].filter((path) => !done.some((asset) => asset.path === path));
	if (!fresh.length) return done;
	const loaded = await Promise.all(fresh.map((path) => load_asset(new URL(path))));
	return await load_assets(
		loaded.flatMap((asset) => asset.imports),
		[...done, ...loaded],
	);
}

async function measure(html: string, url: URL): Promise<Required<Budget>> {
	const linked = captures(html, /(?:href|src|component-url|renderer-url|before-hydration-url)="([^"]+\.(?:css|js))"/g);
	const assets = await load_assets(linked.map((path) => new URL(path, url).href));
	const of_kind = (suffix: string) => assets.filter((asset) => asset.path.endsWith(suffix)).map((a) => a.text);
	// Inline scripts are left to the HTML ceiling; the JS budget is for the files a page loads.
	const inline_css = captures(html, /<style[^>]*>([\s\S]*?)<\/style>/g);
	const total = (texts: string[]) => texts.reduce((sum, text) => sum + gzip_kb(text), 0);
	return {
		html: gzip_kb(html),
		raw: new TextEncoder().encode(html).byteLength / 1024,
		css: total([...of_kind(".css"), ...inline_css]),
		js: total(of_kind(".js")),
	};
}

export function over_budget(sizes: Required<Budget>, budget: Budget, scale = 1): string[] {
	return (["html", "raw", "css", "js"] as const).flatMap((kind) => {
		const ceiling = budget[kind];
		if (ceiling === undefined || sizes[kind] <= ceiling * scale) return [];
		return [`${kind} ${sizes[kind].toFixed(1)} KB over ${(ceiling * scale).toFixed(2)} KB`];
	});
}

async function inspect_response(check: Check, url: URL, scale: number): Promise<Outcome> {
	const response = await fetch(url, { redirect: "manual" });
	const type = response.headers.get("content-type") ?? "";
	const body = await response.text();
	const sizes = check.budget && response.status === check.status ? await measure(body, url) : undefined;
	const notes = [
		response.status === check.status ? undefined : `expected ${check.status.toString()}`,
		type.startsWith(check.type) ? undefined : `content-type ${type || "missing"}`,
		check.includes && !body.includes(check.includes) ? `body missing ${check.includes}` : undefined,
		check.inspect?.(body),
		...(sizes && check.budget ? over_budget(sizes, check.budget, scale) : []),
	].filter((note) => note !== undefined);
	const summary = sizes
		? Object.entries(sizes)
				.map(([kind, kb]) => `${kind} ${kb.toFixed(1)}`)
				.join(" ")
		: "";
	return { status: response.status, notes, sizes: summary };
}

const attempt = (check: Check, url: URL, scale: number): Promise<Outcome> =>
	inspect_response(check, url, scale).catch((error: unknown) => ({ status: 0, notes: [String(error)], sizes: "" }));

// A cold cache right after a deploy can fail a check once, so each failed check gets one more try.
async function run_check(check: Check, base: string, scale: number): Promise<boolean> {
	const url = new URL(check.path, base);
	const first = await attempt(check, url, scale);
	const retried = first.notes.length > 0;
	if (retried) {
		console.log(`RETRY ${url.href} in ${(RETRY_MS / 1000).toString()}s: ${first.notes.join("; ")}`);
		await Bun.sleep(RETRY_MS);
	}
	const last = retried ? await attempt(check, url, scale) : first;
	const passed = last.notes.length === 0;
	const details = [
		last.sizes && `[KB: ${last.sizes}]`,
		retried && "(retried)",
		!passed && `-- ${last.notes.join("; ")}`,
	];
	console.log(
		[passed ? "PASS" : "FAIL", last.status.toString(), url.href, ...details.filter((part) => part)].join(" "),
	);
	return passed;
}

async function find_post(base: string): Promise<string> {
	const xml = await fetch(new URL("/sitemap-index.xml", base))
		.then((response) => response.text())
		.catch(() => "");
	return /<loc>https?:\/\/[^/<]+(\/blog\/[^/<]+\/[^/<]+)<\/loc>/.exec(xml)?.[1] ?? STABLE_POST;
}

export async function main() {
	const base = process.env.BASE_URL ?? process.argv.at(2);
	if (!base) {
		console.error("Usage: BASE_URL=https://... bun run smoke");
		process.exit(2);
	}

	// Multiplies every ceiling: SMOKE_BUDGET_SCALE=0.01 proves that the budgets can fail.
	const scale = Number(process.env.SMOKE_BUDGET_SCALE ?? 1);
	if (!(scale > 0)) {
		console.error("SMOKE_BUDGET_SCALE must be a positive number");
		process.exit(2);
	}

	const is_local = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(base);
	const checks = checks_for(await find_post(base), new URL(base).hostname === SITE_HOST);
	const active = checks.filter((check) => !(is_local && check.skip_local));
	const skipped = checks.filter((check) => is_local && check.skip_local);

	const results = await Promise.all(active.map((check) => run_check(check, base, scale)));
	skipped.map((check) => {
		console.log(`SKIP --- (local-only skip) ${new URL(check.path, base).href}`);
		return check;
	});
	const failed = results.filter((passed) => !passed).length;
	if (failed) {
		console.error(`\n${failed.toString()}/${results.length.toString()} checks failed`);
		process.exit(1);
	}
	const note = skipped.length ? ` (${skipped.length.toString()} skipped)` : "";
	console.log(`\nAll ${results.length.toString()} checks passed${note}`);
}

if (import.meta.main) await main();
