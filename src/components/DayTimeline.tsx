// Rendered with no client directive: static HTML, so thousands of rows cost no script.
import { Timeline } from "@f0rbit/ui";
import type { DayGroup, LogRow, Row } from "../lib/timeline";
import { format_date, plural } from "../lib/time";

const link = (row: Row) => (
	<a data-testid={row.sha ? "activity-event" : undefined} class="event" href={row.href}>
		{row.sha && <span class="meta activity-hash">{row.sha}</span>}
		<span>{row.title}</span>
	</a>
);

const entry = (row: LogRow) => (
	<>
		{link(row)}
		{row.carried.length > 0 && <div class="carried">{row.carried.map(link)}</div>}
	</>
);

// `--rows` sizes a group the browser hasn't drawn yet, so jumps to a date land close.
const rows = (group: DayGroup) => (
	<div class="rows" style={{ "--rows": String(group.rows.reduce((sum, row) => sum + 1 + row.carried.length, 0)) }}>
		{group.rows.map(entry)}
	</div>
);

export default function DayTimeline(props: { groups: DayGroup[] }) {
	return (
		<Timeline
			items={props.groups.map((group) => ({
				id: group.key,
				title: (
					<span class="day-anchor" id={group.anchor}>
						{plural(group.count, group.noun)} {group.preposition} <b>{group.source}</b>
					</span>
				),
				meta: <time datetime={group.day}>{format_date(group.day)}</time>,
				description: rows(group),
			}))}
		/>
	);
}
