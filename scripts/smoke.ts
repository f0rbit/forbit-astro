#!/usr/bin/env bun

type Check = {
	path: string;
	expectStatus: number;
	expectContentType?: string;
	/** Substring the response body must contain. */
	expectBody?: string;
	skipLocal?: boolean;
	/** Body-level assertion; returns a failure note, or undefined when the body is fine. */
	inspectBody?: (body: string) => string | undefined;
};

// Each rendered timeline row carries this attribute (src/components/activity/Timeline.astro).
const ACTIVITY_EVENT = 'data-testid="activity-event"';

// A row that names no commit (sha link, or a commit list) is a bare title with no repo: the
// merged-PR regression that rendered "<title>" alone. Every row must carry one of these.
const ROW_MARKERS = ["activity-hash", "commit-entry-hash"];

function rows_without_commit(body: string): string | undefined {
	const rows = body.split(ACTIVITY_EVENT).slice(1);
	const bare = rows.filter((row) => !ROW_MARKERS.some((marker) => row.includes(marker)));
	return bare.length
		? `${bare.length.toString()}/${rows.length.toString()} activity rows lack a sha link or commit list`
		: undefined;
}

export async function main() {
	const BASE_URL = process.env.BASE_URL ?? process.argv[2];
	if (!BASE_URL) {
		console.error("Usage: BASE_URL=https://... bun run smoke");
		process.exit(2);
	}

	const is_local = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(BASE_URL);

	const checks: Check[] = [
		{
			path: "/",
			expectStatus: 200,
			expectContentType: "text/html",
			expectBody: ACTIVITY_EVENT,
			inspectBody: rows_without_commit,
		},
		{ path: "/projects", expectStatus: 200, expectContentType: "text/html" },
		{ path: "/blog", expectStatus: 200, expectContentType: "text/html" },
		{
			path: "/timeline",
			expectStatus: 200,
			expectContentType: "text/html",
			expectBody: ACTIVITY_EVENT,
			inspectBody: rows_without_commit,
		},
		{ path: "/og/default.png", expectStatus: 200, expectContentType: "image/png" },
		{ path: "/sitemap-index.xml", expectStatus: 200, expectContentType: "application/xml", skipLocal: true },
	];

	const active = checks.filter((c) => !(is_local && c.skipLocal));
	const skipped = checks.filter((c) => is_local && c.skipLocal);

	const results = await Promise.all(
		active.map(async (c) => {
			const url = new URL(c.path, BASE_URL).toString();
			// eslint-disable-next-line functional/no-try-statements -- smoke script converts a thrown fetch failure into a plain result object; not worth a Result wrapper for a one-off CLI check
			try {
				const r = await fetch(url, { redirect: "manual" });
				const ct = r.headers.get("content-type") ?? "";
				const ok_status = r.status === c.expectStatus;
				const ok_type = !c.expectContentType || ct.startsWith(c.expectContentType);
				const body = c.expectBody ? await r.text() : "";
				const missing = c.expectBody && !body.includes(c.expectBody) ? `body missing ${c.expectBody}` : undefined;
				const note = missing ?? (c.inspectBody ? c.inspectBody(body) : undefined);
				return { ...c, url, status: r.status, contentType: ct, ok: ok_status && ok_type && !note, note };
			} catch (err) {
				return { ...c, url, status: 0, contentType: "fetch-failed", ok: false, err: String(err) };
			}
		}),
	);

	let failed = 0;
	for (const r of results) {
		const tag = r.ok ? "PASS" : "FAIL";
		const note = "note" in r && r.note ? ` (${r.note})` : "";
		console.log(`${tag} ${r.status.toString()} ${r.contentType.split(";")[0]} ${r.url}${note}`);
		if (!r.ok) failed++;
	}
	for (const s of skipped) {
		console.log(`SKIP --- (local-only skip) ${new URL(s.path, BASE_URL).toString()}`);
	}
	if (failed) {
		console.error(`\n${failed.toString()}/${results.length.toString()} checks failed`);
		process.exit(1);
	}
	console.log(
		`\nAll ${results.length.toString()} checks passed${skipped.length ? ` (${skipped.length.toString()} skipped)` : ""}`,
	);
}

await main();
