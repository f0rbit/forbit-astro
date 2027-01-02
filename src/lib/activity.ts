import type { CommitGroup, DateGroup, TimelineItem } from "@devpad/api";

const DAY_MS = 24 * 60 * 60 * 1000;

/** How far back forbit asks devpad for activity: a year of public history. */
export const TIMELINE_WINDOW_DAYS = 365;
export const TRACE_WEEKS = 52;
const SUPPORTING_LINES = 1;

export type PullRequest = { number: number; url: string; commits: number };

/** Every feed row is a commit: merged PRs become their merge commit, unmerged PRs are dropped (see `to_history`). */
export type FeedItem = {
	sha: string;
	title: string;
	permalink: string;
	/** Epoch ms. */
	date: number;
	/** "owner/name" */
	repo: string;
	/** Set only on a merged pull request's row, which stands for `pr.commits` commits. */
	pr?: PullRequest;
};

export type CarriedCommit = { sha: string; title: string; url: string };

/** A feed row plus, for a merged PR, those of its own commits that devpad sent. */
export type HistoryItem = FeedItem & { carried?: CarriedCommit[] };

/** A row that counts as no commit: a post, a comment, or an unmerged PR devpad sent no commits for. */
export type OtherItem = { source: string; type: string; title: string; url: string; date: number };

export type HeadlineKind = "release" | "pr" | "feature" | "fix" | "other";

export type Headline = {
	/** The title without its conventional-commit prefix or trailing "(#123)". */
	text: string;
	kind: HeadlineKind;
	scope: string | null;
	breaking: boolean;
	item: FeedItem;
};

export type RepoWeek = {
	/** Monday, UTC YYYY-MM-DD. */
	start: string;
	/** Sunday, or `today` for the running week. */
	end: string;
	commits: number;
	breaking: boolean;
	/** null when the week is maintenance only: show the commit count instead. */
	headline: Headline | null;
	supporting: Headline[];
	/** All of the week's rows, newest first. */
	rows: FeedItem[];
};

export type RepoActivity = { repo: string; date: number; week: RepoWeek };

/** The name in "owner/name". */
export const short_name = (repo: string): string => repo.slice(repo.indexOf("/") + 1);

function commit_from_item(item: TimelineItem): FeedItem | null {
	if (item.payload.type !== "commit") return null;
	return {
		date: Date.parse(item.timestamp),
		title: item.title,
		permalink: item.url,
		sha: item.payload.sha,
		repo: item.payload.repo,
	};
}

// devpad moves a merged PR's squash/merge commit out of the commit groups and onto the PR, so the
// PR is the only trace of that main-branch commit: render it as that commit, like the old feed did.
function merged_pull_request_from_item(item: TimelineItem): FeedItem | null {
	if (item.payload.type !== "pull_request" || item.payload.state !== "merged") return null;
	const { repo, number, merge_commit_sha, commit_shas } = item.payload;
	const sha = merge_commit_sha ?? commit_shas.at(-1);
	if (!sha) return null;
	return {
		date: Date.parse(item.timestamp),
		title: item.title,
		permalink: `https://github.com/${repo}/commit/${sha}`,
		sha,
		repo,
		pr: { number, url: item.url, commits: Math.max(commit_shas.length, 1) },
	};
}

function items_from_entry(entry: TimelineItem | CommitGroup): FeedItem[] {
	if (entry.type === "commit_group") {
		return entry.commits.map(commit_from_item).filter((commit) => commit !== null);
	}
	const item = commit_from_item(entry) ?? merged_pull_request_from_item(entry);
	return item ? [item] : [];
}

// A merged PR's row wins over a plain commit with the same sha: it carries the PR's heatmap weight.
function dedupe_by_sha(items: FeedItem[]): FeedItem[] {
	const by_sha = items.reduce<Map<string, FeedItem>>((seen, item) => {
		const kept = seen.get(item.sha);
		if (!kept || (!kept.pr && item.pr)) seen.set(item.sha, item);
		return seen;
	}, new Map());
	return [...by_sha.values()];
}

const newest_first = (a: FeedItem, b: FeedItem): number => b.date - a.date || a.sha.localeCompare(b.sha);

/**
 * Flattens devpad's date/commit groups back into forbit's flat feed shape, newest first.
 * devpad's grouping is deliberately discarded.
 * Merged pull requests become a commit row for their merge commit; open and closed PRs and
 * non-GitHub item types (posts, videos, ...) are dropped. Rows are unique by sha.
 */
export function to_feed_items(groups: DateGroup[]): FeedItem[] {
	return dedupe_by_sha(groups.flatMap((group) => group.items.flatMap(items_from_entry))).toSorted(newest_first);
}

function pull_from_entry(entry: TimelineItem | CommitGroup) {
	if (entry.type === "commit_group" || entry.payload.type !== "pull_request") return [];
	const { url, timestamp, payload } = entry;
	const commits = payload.commits.map((commit) => ({ ...commit, title: commit.message.split("\n")[0] }));
	return [{ ...payload, commits, url, date: Date.parse(timestamp) }];
}

type Pull = ReturnType<typeof pull_from_entry>[number];

function other_from_entry(entry: TimelineItem | CommitGroup): OtherItem[] {
	if (entry.type === "commit_group" || entry.type === "commit" || entry.type === "pull_request") return [];
	const { platform, type, title, url, timestamp } = entry;
	return [{ source: platform, type, url, title: title || url, date: Date.parse(timestamp) }];
}

// devpad sends no date for a PR's commits, so they take the PR's.
const commits_of_pull = ({ commits, repo, date }: Pull): FeedItem[] =>
	commits.map(({ sha, title, url }) => ({ sha, title, permalink: url, date, repo }));

const row_for_pull = ({ repo, number, state, title, url, date }: Pull): OtherItem => {
	const label = `${title} (#${number.toString()} · ${state})`;
	return { source: short_name(repo), type: "pull request", title: label, url, date };
};

/** Everything devpad sent, including the unmerged PRs' commits and the items the feed drops. */
export function to_history(groups: DateGroup[]): { commits: HistoryItem[]; others: OtherItem[] } {
	const entries = groups.flatMap((group) => group.items);
	const pulls = entries.flatMap(pull_from_entry);
	const merged = pulls.filter((pull) => pull.state === "merged");
	const unmerged = pulls.filter((pull) => pull.state !== "merged");
	const rows = to_feed_items(groups);
	const own_row = new Set(rows.map((row) => row.sha));
	const carried = new Map(merged.map((pull) => [pull.url, pull.commits.toReversed()]));
	const listed = rows.map((row) => {
		if (!row.pr) return row;
		// A commit that already has a row of its own isn't listed a second time.
		const commits = (carried.get(row.pr.url) ?? []).filter((c) => c.sha === row.sha || !own_row.has(c.sha));
		return { ...row, carried: commits.map(({ sha, title, url }) => ({ sha, title, url })) };
	});
	// What a row or a merged PR's count already covers; the rest is counted once each.
	const counted = new Set([...own_row, ...merged.flatMap((p) => [...p.commit_shas, p.merge_commit_sha ?? ""])]);
	const extra = unmerged.flatMap(commits_of_pull).filter((commit) => !counted.has(commit.sha));
	const unique = new Map(extra.map((commit) => [commit.sha, commit]));
	const bare = unmerged.filter((pull) => pull.commits.length === 0).map(row_for_pull);
	return {
		commits: [...listed, ...unique.values()].toSorted(newest_first),
		others: [...entries.flatMap(other_from_entry), ...bare],
	};
}

/**
 * One entry per counted commit. Every total goes through this: a merged PR counts its own commits
 * (at least one, never the merge commit on top) on the PR's date.
 */
export function commit_events(items: FeedItem[]): FeedItem[] {
	return items.flatMap((item) => Array.from({ length: item.pr?.commits ?? 1 }, () => item));
}

/** The UTC YYYY-MM-DD of an epoch ms timestamp. */
export function utc_day(ms: number): string {
	return new Date(ms).toISOString().slice(0, 10);
}

/** devpad's `since` is an inclusive UTC YYYY-MM-DD. */
export function timeline_since(now_ms: number): string {
	return utc_day(now_ms - TIMELINE_WINDOW_DAYS * DAY_MS);
}

const add_days = (day: string, days: number): string => utc_day(Date.parse(day) + days * DAY_MS);

const monday_of = (day: string): string => add_days(day, -((new Date(day).getUTCDay() + 6) % 7));

/** A GitHub URL or "owner/name" as lower-case "owner/name"; null for anything else. */
export function repo_name(repo_url: string): string | null {
	const match =
		/^(?:(?:https?:\/\/|git@)?(?:www\.)?github\.com[/:])?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(
			repo_url.trim(),
		);
	return match ? `${match[1]}/${match[2]}`.toLowerCase() : null;
}

export function events_for_repo(items: FeedItem[], repo_url: string): FeedItem[] {
	const name = repo_name(repo_url);
	return items.filter((item) => item.repo.toLowerCase() === name);
}

function group_by(items: FeedItem[], key: (item: FeedItem) => string): Map<string, FeedItem[]> {
	return items.reduce<Map<string, FeedItem[]>>((groups, item) => {
		const name = key(item);
		const group = groups.get(name);
		if (group) group.push(item);
		else groups.set(name, [item]);
		return groups;
	}, new Map());
}

function count_by(items: FeedItem[], key: (item: FeedItem) => string): Map<string, number> {
	return new Map([...group_by(commit_events(items), key)].map(([name, events]) => [name, events.length]));
}

/** Commits per UTC day. Days without commits are absent. */
export function daily_counts(items: FeedItem[]): Record<string, number> {
	return Object.fromEntries(count_by(items, (item) => utc_day(item.date)));
}

/** Commits per Monday-UTC week, oldest first, ending with the week of `today`. */
export function weekly_trace(items: FeedItem[], today: string): number[] {
	const counts = count_by(items, (item) => monday_of(utc_day(item.date)));
	const last = monday_of(today);
	return Array.from(
		{ length: TRACE_WEEKS },
		(_, index) => counts.get(add_days(last, (index - TRACE_WEEKS + 1) * 7)) ?? 0,
	);
}

type Title = { type: string; scope: string | null; breaking: boolean; text: string };

const MAINTENANCE = new Set(["build", "chore", "ci", "deps", "docs", "refactor", "style", "test"]);
const PREFIXES = new Set([...MAINTENANCE, "feat", "fix", "perf", "release"]);
const RANKS: HeadlineKind[] = ["release", "pr", "feature", "fix", "other"];
const RELEASE = /^(?:release\b|chore\(release\)|chore: release\b|v?\d+\.\d+\.\d+$)/i;

function parse_title(title: string): Title {
	const match = /^([a-z]+)(?:\(([^)]*)\))?(!)?:\s*(.+)$/i.exec(title);
	const type = match?.[1].toLowerCase() ?? "";
	if (!match || !PREFIXES.has(type)) return { type: "", scope: null, breaking: false, text: title };
	return { type, scope: match.at(2) ?? null, breaking: match.at(3) === "!", text: match[4] };
}

/** null for maintenance work, which never headlines a week. */
function headline_for(item: FeedItem): Headline | null {
	const { type, scope, breaking, text } = parse_title(item.title);
	const clean = text.replace(/\s*\(#\d+\)$/, "");
	const found = (kind: HeadlineKind): Headline => ({ text: clean, kind, scope, breaking, item });
	if (RELEASE.test(item.title)) return found("release");
	if ((MAINTENANCE.has(type) && !breaking) || /^(?:Merge |Revert ")/.test(item.title)) return null;
	if (item.pr) return found("pr");
	if (type === "feat" || breaking) return found("feature");
	return found(type === "fix" ? "fix" : "other");
}

// feat over fix over everything else (-1).
const type_weight = ({ item }: Headline): number => ["fix", "feat"].indexOf(parse_title(item.title).type);

const by_weight = (a: Headline, b: Headline): number =>
	Number(b.breaking) - Number(a.breaking) ||
	RANKS.indexOf(a.kind) - RANKS.indexOf(b.kind) ||
	type_weight(b) - type_weight(a);

function to_week(start: string, items: FeedItem[], today: string): RepoWeek {
	const rows = items.toSorted(newest_first);
	const ranked = rows
		.map(headline_for)
		.filter((found) => found !== null)
		.toSorted(by_weight);
	const headline = ranked.at(0) ?? null;
	const same_kind = (line: Headline) => Number(line.kind === headline?.kind);
	const supporting = ranked.slice(1).toSorted((a, b) => same_kind(a) - same_kind(b));
	const sunday = add_days(start, 6);
	return {
		start,
		end: sunday < today ? sunday : today,
		commits: commit_events(rows).length,
		breaking: rows.some((row) => parse_title(row.title).breaking),
		headline,
		supporting: supporting.slice(0, SUPPORTING_LINES),
		rows,
	};
}

/** The active Monday-UTC weeks, newest first. Pass one repo's items. */
export function repo_weeks(items: FeedItem[], today: string): RepoWeek[] {
	return [...group_by(items, (item) => monday_of(utc_day(item.date)))]
		.toSorted(([a], [b]) => b.localeCompare(a))
		.map(([start, rows]) => to_week(start, rows, today));
}

/** Each repo's latest active week, most recently active first, ties by repo name. */
export function latest_by_repo(items: FeedItem[], today: string): RepoActivity[] {
	return [...group_by(items, (item) => item.repo.toLowerCase()).values()]
		.map((rows) => {
			const [week] = repo_weeks(rows, today);
			return { repo: week.rows[0].repo, date: week.rows[0].date, week };
		})
		.toSorted((a, b) => b.date - a.date || short_name(a.repo).localeCompare(short_name(b.repo)));
}
