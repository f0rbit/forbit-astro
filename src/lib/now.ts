import type { Now } from "../assets/now";

const DAY_MS = 24 * 60 * 60 * 1000;
const SHOWN_DAYS = 30;

/** `today` is a UTC YYYY-MM-DD. A stale, future or blank line isn't "now". */
export function visible_now(now: Now | null, today: string): Now | null {
	if (!now || !now.text.trim()) return null;
	const age = (Date.parse(today) - Date.parse(now.date)) / DAY_MS;
	return age >= 0 && age < SHOWN_DAYS ? now : null;
}
