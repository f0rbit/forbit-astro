import { utc_day } from "./activity";

export type DayRequest = { day: string | null; page: number };

// The round trip rejects days the parser would roll over, such as 30 February.
const is_day = (value: string): boolean =>
	/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && utc_day(Date.parse(value)) === value;

/** `?day=&page=` for a window of UTC days; null when the address can't exist. */
export function day_request(params: URLSearchParams, start: string, end: string): DayRequest | null {
	const day = params.get("day");
	const page = params.get("page") ?? "1";
	if (day !== null && !(is_day(day) && day >= start && day <= end)) return null;
	return /^[1-9]\d*$/.test(page) ? { day, page: Number(page) } : null;
}

/** `[YYYY-MM, days]` pairs, newest first. */
export function days_by_month(days: string[]): [string, string[]][] {
	const months = days
		.toSorted()
		.toReversed()
		.reduce<Map<string, string[]>>((found, day) => {
			const month = day.slice(0, 7);
			return found.set(month, [...(found.get(month) ?? []), day]);
		}, new Map());
	return [...months];
}
