const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Parts = { day: string; month: string; year: string };

function date_parts(value: string | number): Parts {
	const date = new Date(value);
	return {
		day: date.getUTCDate().toString().padStart(2, "0"),
		month: MONTHS[date.getUTCMonth()],
		year: date.getUTCFullYear().toString(),
	};
}

/** "09 Dec 2026", always in UTC. Hand-built because en-GB's `Intl` spells September "Sept". */
export function format_date(value: string | number): string {
	const { day, month, year } = date_parts(value);
	return `${day} ${month} ${year}`;
}

/** "28–30 Dec 2026", "28 Nov – 04 Dec 2026" or "28 Dec 2026 – 03 Jan 2027", in UTC. */
export function format_date_range(start: string | number, end: string | number): string {
	const from = date_parts(start);
	const to = date_parts(end);
	const last = format_date(end);
	if (from.year !== to.year) return `${format_date(start)} – ${last}`;
	if (from.month !== to.month) return `${from.day} ${from.month} – ${last}`;
	if (from.day !== to.day) return `${from.day}–${last}`;
	return last;
}

/** "1 commit", "4,183 commits". */
export const plural = (count: number, noun: string): string =>
	`${count.toLocaleString("en-AU")} ${noun}${count === 1 ? "" : "s"}`;
