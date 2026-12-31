import { CalendarHeatmap, heatmapWeeks } from "@f0rbit/ui";
import { onSettled } from "solid-js";
import { plural } from "../lib/time";

type Props = {
	/** Commits per UTC day. */
	values: Record<string, number>;
	start: string;
	end: string;
	/** The day named in the address. */
	selected?: string;
};

// Scrolls only the calendar: `scrollIntoView` would move the page as well.
function reveal(host: HTMLElement, day: string): void {
	const scroller = host.querySelector(".calendar-heatmap-scroll");
	const cell = host.querySelector(`[data-date="${day}"]`);
	if (!scroller || !cell) return;
	cell.setAttribute("aria-current", "date");
	// The library has no selected day: hovering it is what makes the readout name it.
	cell.dispatchEvent(new MouseEvent("mouseenter"));
	const box = scroller.getBoundingClientRect();
	const target = cell.getBoundingClientRect();
	if (target.left >= box.left && target.right <= box.right) return;
	scroller.scrollBy({ left: target.left - box.left - box.width / 2 });
}

export default function Heatmap(props: Props) {
	let host: HTMLDivElement | undefined;
	onSettled(() => {
		if (host && props.selected) reveal(host, props.selected);
	});

	return (
		<div
			ref={(element: HTMLDivElement) => {
				host = element;
			}}
			style={{ "--weeks": String(heatmapWeeks(props.start, props.end, 1).length) }}
		>
			<CalendarHeatmap
				label="commits"
				start={props.start}
				end={props.end}
				values={props.values}
				locale="en-GB"
				formatValue={(value) => (value === 0 ? "No commits" : plural(value, "commit"))}
				onSelect={(day) => {
					window.location.assign(`/timeline?day=${day}`);
				}}
			/>
		</div>
	);
}
