import { short_name, utc_day, type HistoryItem, type OtherItem } from "./activity";
import { plural } from "./time";

/** Rows without a `sha` aren't commits. */
export type Row = { sha?: string; title: string; href: string };
export type LogRow = Row & { carried: Row[] };

/** One source's activity on one UTC day. */
export type DayGroup = {
	key: string;
	day: string;
	/** The day itself, on its first group only: the page's `#YYYY-MM-DD` targets. */
	anchor?: string;
	preposition: "to" | "on";
	source: string;
	noun: string;
	count: number;
	rows: LogRow[];
};

type Entry = Omit<DayGroup, "anchor" | "count" | "rows"> & { date: number; weight: number; row: LogRow };

const short_sha = (sha: string): string => sha.slice(0, 7);

function commit_entry({ date, repo, sha, title, permalink, pr, carried = [] }: HistoryItem): Entry {
	const day = utc_day(date);
	// A merged pull request's row stands for all its commits and links to the pull request.
	const label = pr
		? `${title.replace(/\s*\(#\d+\)$/, "")} (#${pr.number.toString()} · ${plural(pr.commits, "commit")})`
		: title;
	const row = {
		sha: short_sha(sha),
		title: label,
		href: pr?.url ?? permalink,
		carried: carried.map((commit) => ({ sha: short_sha(commit.sha), title: commit.title, href: commit.url })),
	};
	const weight = pr?.commits ?? 1;
	return { key: `${day} ${repo}`, day, date, preposition: "to", source: short_name(repo), noun: "commit", weight, row };
}

function other_entry({ date, source, type, title, url }: OtherItem): Entry {
	const day = utc_day(date);
	const row = { title, href: url, carried: [] };
	return { key: `${day} ${source} ${type}`, day, date, preposition: "on", source, noun: type, weight: 1, row };
}

/** Days newest first; within a day, the source with the latest event leads. */
export function day_groups(commits: HistoryItem[], others: OtherItem[]): DayGroup[] {
	const entries = [...commits.map(commit_entry), ...others.map(other_entry)].toSorted((a, b) => b.date - a.date);
	const groups = entries.reduce<Map<string, DayGroup>>((found, { date: _, weight, row, ...head }) => {
		const group = found.get(head.key) ?? { ...head, count: 0, rows: [] };
		group.count += weight;
		group.rows.push(row);
		return found.set(head.key, group);
	}, new Map());
	return [...groups.values()].map((group, index, all) =>
		all[index - 1]?.day === group.day ? group : { ...group, anchor: group.day },
	);
}
