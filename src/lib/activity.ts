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
};

export type FeedPullRequest = {
	category: "PULL_REQUEST";
	date: number;
	title: string;
	permalink: string;
	project: string;
	owner: string;
	/** The PR's own commits, dated at the PR's timestamp (devpad carries no per-commit time for them). */
	commits: FeedCommit[];
};

export type FeedItem = FeedCommit | FeedPullRequest;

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

function first_line(message: string): string {
	return message.split("\n", 1)[0] ?? "";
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

function pull_request_from_item(item: TimelineItem): FeedPullRequest | null {
	if (item.payload.type !== "pull_request") return null;
	const date = Date.parse(item.timestamp);
	const repo = split_repo(item.payload.repo);
	return {
		category: "PULL_REQUEST",
		date,
		title: item.title,
		permalink: item.url,
		...repo,
		commits: item.payload.commits.map((commit) => ({
			category: "GITHUB",
			date,
			title: first_line(commit.message),
			permalink: commit.url,
			sha: commit.sha,
			...repo,
		})),
	};
}

function items_from_entry(entry: TimelineItem | CommitGroup): FeedItem[] {
	if (entry.type === "commit_group") {
		return entry.commits.map(commit_from_item).filter((commit) => commit !== null);
	}
	const item = commit_from_item(entry) ?? pull_request_from_item(entry);
	return item ? [item] : [];
}

/**
 * Flattens devpad's date/commit groups back into forbit's flat feed shape, newest first.
 * devpad's grouping is deliberately discarded: `get_timeline` owns forbit's grouping.
 * Non-GitHub item types (posts, videos, ...) are dropped.
 */
export function to_feed_items(groups: DateGroup[]): FeedItem[] {
	return groups.flatMap((group) => group.items.flatMap(items_from_entry)).toSorted((a, b) => b.date - a.date);
}

/** Every commit in the feed, including the commits carried by pull requests. Drives the heatmap and stats. */
export function commit_events(items: FeedItem[]): FeedCommit[] {
	return items.flatMap((item) => (item.category === "GITHUB" ? [item] : item.commits));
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
	if (item.category === "GITHUB" && group_commits) {
		if (joins_run(state.run, item)) return { events: state.events, run: [...state.run, item] };
		return { events: flush(state), run: [item] };
	}
	return { events: [...flush(state), item], run: [] };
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
