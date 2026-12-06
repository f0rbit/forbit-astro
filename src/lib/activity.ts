import type { CommitGroup, DateGroup, TimelineItem } from "@devpad/api";

const DAY_MS = 24 * 60 * 60 * 1000;
const GROUP_WINDOW_MS = 3 * DAY_MS;

/** How far back forbit asks devpad for activity: the /timeline heatmap shows 52 weeks. */
export const TIMELINE_WINDOW_DAYS = 365;

export type FeedCommit = {
	category: "GITHUB";
	date: number;
	title: string;
	permalink: string;
	sha: string;
	project: string;
	owner: string;
	/** Set only on a merged pull request's row: how many commits it stands for in the heatmap/stats. */
	pr_commits?: number;
};

/** Every feed row is a commit: merged PRs become their merge commit, unmerged PRs are dropped. */
export type FeedItem = FeedCommit;

export type CommitsEvent = {
	category: "COMMITS";
	commits: FeedCommit[];
	date: number;
	title: string;
	project: string;
};

export type TimelineEvent = FeedItem | CommitsEvent;

type RepoName = { owner: string; project: string };

function split_repo(repo: string): RepoName {
	const slash = repo.indexOf("/");
	if (slash === -1) return { owner: "", project: repo };
	return { owner: repo.slice(0, slash), project: repo.slice(slash + 1) };
}

function commit_from_item(item: TimelineItem): FeedCommit | null {
	if (item.payload.type !== "commit") return null;
	return {
		category: "GITHUB",
		date: Date.parse(item.timestamp),
		title: item.title,
		permalink: item.url,
		sha: item.payload.sha,
		...split_repo(item.payload.repo),
	};
}

// devpad moves a merged PR's squash/merge commit out of the commit groups and onto the PR, so the
// PR is the only trace of that main-branch commit: render it as that commit, like the old feed did.
function merged_pull_request_from_item(item: TimelineItem): FeedCommit | null {
	if (item.payload.type !== "pull_request" || item.payload.state !== "merged") return null;
	const { repo, merge_commit_sha, commit_shas } = item.payload;
	const sha = merge_commit_sha ?? commit_shas.at(-1);
	if (!sha) return null;
	return {
		category: "GITHUB",
		date: Date.parse(item.timestamp),
		title: item.title,
		permalink: `https://github.com/${repo}/commit/${sha}`,
		sha,
		...split_repo(repo),
		pr_commits: Math.max(commit_shas.length, 1),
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
		if (!kept || (kept.pr_commits === undefined && item.pr_commits !== undefined)) seen.set(item.sha, item);
		return seen;
	}, new Map());
	return [...by_sha.values()];
}

/**
 * Flattens devpad's date/commit groups back into forbit's flat feed shape, newest first.
 * devpad's grouping is deliberately discarded: `get_timeline` owns forbit's grouping.
 * Merged pull requests become a commit row for their merge commit; open and closed PRs and
 * non-GitHub item types (posts, videos, ...) are dropped. Rows are unique by sha.
 */
export function to_feed_items(groups: DateGroup[]): FeedItem[] {
	return dedupe_by_sha(groups.flatMap((group) => group.items.flatMap(items_from_entry))).toSorted(
		(a, b) => b.date - a.date,
	);
}

/**
 * One entry per counted commit. Drives the heatmap and stats: a merged PR counts its own commits
 * (at least one, never the merge commit on top) on the PR's date.
 */
export function commit_events(items: FeedItem[]): FeedCommit[] {
	return items.flatMap((item) => Array.from({ length: item.pr_commits ?? 1 }, () => item));
}

/** devpad's `since` is an inclusive UTC YYYY-MM-DD. */
export function timeline_since(now_ms: number): string {
	return new Date(now_ms - TIMELINE_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
}

function repo_label(commit: FeedCommit): string {
	return commit.owner ? `${commit.owner}/${commit.project}` : commit.project;
}

function commits_event(commits: FeedCommit[]): CommitsEvent {
	const newest_first = commits.toReversed();
	const oldest = commits[0];
	const newest = commits[commits.length - 1];
	return {
		category: "COMMITS",
		commits: newest_first,
		date: newest.date,
		title: `${commits.length.toString()} commits to ${repo_label(oldest)}`,
		project: oldest.project,
	};
}

type GroupState = { events: TimelineEvent[]; run: FeedCommit[] };

function flush(state: GroupState): TimelineEvent[] {
	return state.run.length > 0 ? [...state.events, commits_event(state.run)] : state.events;
}

function joins_run(run: FeedCommit[], commit: FeedCommit): boolean {
	if (run.length === 0) return true;
	const last = run[run.length - 1];
	return commit.project === run[0].project && commit.date - last.date <= GROUP_WINDOW_MS;
}

function step(state: GroupState, item: FeedItem, group_commits: boolean): GroupState {
	if (!group_commits) return { events: [...state.events, item], run: [] };
	if (joins_run(state.run, item)) return { events: state.events, run: [...state.run, item] };
	return { events: flush(state), run: [item] };
}

/**
 * forbit's own grouping: consecutive commits to the same project within 3 days of the previous one
 * collapse into one COMMITS event. Input and output are newest first.
 */
export function get_timeline(activities: FeedItem[], group_commits: boolean): TimelineEvent[] {
	const final = activities
		.toReversed()
		.reduce<GroupState>((state, item) => step(state, item, group_commits), { events: [], run: [] });
	return flush(final).toReversed();
}

/** The project page shows only events whose permalink points into the project's repo. */
export function events_for_repo(events: TimelineEvent[], repo_url: string): TimelineEvent[] {
	return events.filter((event) => event.category !== "COMMITS" && event.permalink.includes(repo_url));
}
