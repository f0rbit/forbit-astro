const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "09 Dec 2026", always in UTC. Hand-built because en-GB's `Intl` spells September "Sept". */
export function format_date(value: string | number): string {
	const date = new Date(value);
	const day = date.getUTCDate().toString().padStart(2, "0");
	return `${day} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear().toString()}`;
}
