/**
 * The edge cache header for a page or feed. A response built from part of its data must not
 * outlive the outage by much, and one that failed must not be stored at all.
 */
export function cache_control(s_maxage: number, state: { failed?: boolean; partial?: boolean } = {}): string {
	if (state.failed) return "no-store";
	if (state.partial) return "public, s-maxage=60";
	return `public, s-maxage=${s_maxage.toString()}, stale-while-revalidate=86400`;
}
