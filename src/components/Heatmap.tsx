import { CalendarHeatmap, heatmapWeeks } from "@f0rbit/ui";
import { plural } from "../lib/time";

type Props = {
	/** Commits per UTC day. */
	values: Record<string, number>;
	start: string;
	end: string;
};

export default function Heatmap(props: Props) {
	return (
		<div style={{ "--weeks": String(heatmapWeeks(props.start, props.end, 1).length) }}>
			<CalendarHeatmap
				label="commits"
				start={props.start}
				end={props.end}
				values={props.values}
				locale="en-GB"
				formatValue={(value) => (value === 0 ? "No commits" : plural(value, "commit"))}
				onSelect={(day) => {
					// `assign`, not `hash =`: choosing the same day again scrolls back to it.
					if (props.values[day]) window.location.assign(`#${day}`);
				}}
			/>
		</div>
	);
}
