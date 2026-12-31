import type { FeedItem } from "../../src/lib/activity";

const commit = (repo: string, sha: string, timestamp: string, title: string, message = title) => ({
	id: `github:commit:${repo}:${sha.slice(0, 7)}`,
	platform: "github",
	type: "commit",
	timestamp,
	title,
	url: `https://github.com/${repo}/commit/${sha}`,
	payload: { type: "commit", sha, message, repo, branch: "main" },
});

const commit_group = (repo: string, date: string, commits: ReturnType<typeof commit>[]) => ({
	type: "commit_group",
	repo,
	branch: "main",
	date,
	commits,
	total_additions: 0,
	total_deletions: 0,
	total_files_changed: 0,
});

type PullRequestSpec = {
	repo: string;
	number: number;
	timestamp: string;
	title: string;
	state?: "merged" | "closed" | "open";
	merge_commit_sha?: string | null;
	commits?: { sha: string; message: string }[];
};

const pull_request = ({
	repo,
	number,
	timestamp,
	title,
	state = "merged",
	merge_commit_sha = null,
	commits = [],
}: PullRequestSpec) => ({
	id: `github:pr:${repo}:${number.toString()}`,
	platform: "github",
	type: "pull_request",
	timestamp,
	title,
	url: `https://github.com/${repo}/pull/${number.toString()}`,
	payload: {
		type: "pull_request",
		repo,
		number,
		title,
		state,
		action: state === "open" ? "opened" : "closed",
		head_ref: "feat/x",
		base_ref: "main",
		commit_shas: commits.map((c) => c.sha),
		merge_commit_sha,
		commits: commits.map((c) => ({ ...c, url: `https://github.com/${repo}/commit/${c.sha}` })),
	},
});

const sha = (prefix: string) => prefix.repeat(10);

/** Raw wire body of GET /profiles/public-timeline/timeline (parse it through ProfileTimelineResponseSchema). */
export const PROFILE_TIMELINE_RAW: unknown = {
	meta: {
		profile_id: "profile-1",
		profile_slug: "public-timeline",
		profile_name: "public timeline",
		generated_at: "2026-12-06T00:00:00.000Z",
		has_more: false,
		next_before: null,
	},
	data: {
		groups: [
			{
				date: "2026-12-05",
				items: [
					// open: no timeline row
					pull_request({ repo: "f0rbit/devpad", number: 12, timestamp: "2026-12-05T12:00:00Z", title: "wip: draft" }),
					pull_request({
						repo: "f0rbit/devpad",
						number: 11,
						timestamp: "2026-12-05T11:00:00Z",
						title: "fix: grouping",
						merge_commit_sha: sha("9992"),
						commits: [{ sha: sha("aaa3"), message: "fix: grouping" }],
					}),
					pull_request({
						repo: "f0rbit/devpad",
						number: 10,
						timestamp: "2026-12-05T10:00:00Z",
						title: "feat: media timeline",
						merge_commit_sha: sha("9991"),
						commits: [
							{ sha: sha("aaa1"), message: "feat: provider\n\nlong body" },
							{ sha: sha("aaa2"), message: "fix: mapper" },
						],
					}),
					commit_group("f0rbit/devpad", "2026-12-05", [
						commit("f0rbit/devpad", sha("bbb2"), "2026-12-05T09:00:00Z", "docs: notes"),
						commit("f0rbit/devpad", sha("bbb1"), "2026-12-05T08:00:00Z", "chore: bump"),
					]),
					commit("f0rbit/pulse", sha("ccc1"), "2026-12-05T07:00:00Z", "feat: ingest"),
				],
			},
			{
				date: "2026-12-04",
				items: [
					// the same title merged and closed-unmerged (hackertui #17/#18): only the merged one shows
					pull_request({
						repo: "f0rbit/hackertui",
						number: 18,
						timestamp: "2026-12-04T10:00:00Z",
						title: "release: multi-source feeds",
						merge_commit_sha: sha("9993"),
					}),
					pull_request({
						repo: "f0rbit/hackertui",
						number: 17,
						timestamp: "2026-12-04T09:00:00Z",
						title: "release: multi-source feeds",
						state: "closed",
						commits: [{ sha: sha("aaa4"), message: "release: multi-source feeds" }],
					}),
				],
			},
			{
				date: "2026-12-03",
				items: [
					commit_group("f0rbit/devpad", "2026-12-03", [
						commit("f0rbit/devpad", sha("ddd1"), "2026-12-03T12:00:00Z", "feat: graph"),
					]),
				],
			},
			{
				date: "2026-11-20",
				items: [
					commit_group("acme/widgets", "2026-11-20", [
						commit("acme/widgets", sha("eee2"), "2026-11-20T15:00:00Z", "feat: knob"),
						commit("acme/widgets", sha("eee1"), "2026-11-20T14:00:00Z", "feat: dial"),
					]),
					// no merge sha: falls back to the PR's last commit
					pull_request({
						repo: "acme/widgets",
						number: 2,
						timestamp: "2026-11-20T13:00:00Z",
						title: "feat: widgets v1",
						commits: [
							{ sha: sha("aaa5"), message: "feat: base" },
							{ sha: sha("aaa6"), message: "feat: widgets v1" },
						],
					}),
					// merged with no sha at all: dropped
					pull_request({ repo: "acme/widgets", number: 1, timestamp: "2026-11-20T12:00:00Z", title: "chore: ghost" }),
				],
			},
			{
				date: "2026-11-10",
				items: [
					commit_group("f0rbit/devpad", "2026-11-10", [
						commit("f0rbit/devpad", sha("fff1"), "2026-11-10T11:00:00Z", "init"),
						// same sha as PR #10's merge commit: one row, the PR's
						commit("f0rbit/devpad", sha("9991"), "2026-11-10T10:00:00Z", "duplicate of the merge commit"),
					]),
				],
			},
		],
	},
};

const ms = (iso: string) => Date.parse(iso);

const github = (repo: string, hash: string, iso: string, title: string, pr?: [number, number]): FeedItem => {
	const [owner, project] = repo.split("/");
	return {
		date: ms(iso),
		title,
		permalink: `https://github.com/${repo}/commit/${hash}`,
		sha: hash,
		repo,
		project,
		owner,
		...(pr && { pr: { number: pr[0], url: `https://github.com/${repo}/pull/${pr[0].toString()}`, commits: pr[1] } }),
	};
};

/** What `to_feed_items` must produce from PROFILE_TIMELINE_RAW: forbit's flat feed (commit rows only), newest first. */
export const EXPECTED_FEED_ITEMS: FeedItem[] = [
	github("f0rbit/devpad", sha("9992"), "2026-12-05T11:00:00Z", "fix: grouping", [11, 1]),
	github("f0rbit/devpad", sha("9991"), "2026-12-05T10:00:00Z", "feat: media timeline", [10, 2]),
	github("f0rbit/devpad", sha("bbb2"), "2026-12-05T09:00:00Z", "docs: notes"),
	github("f0rbit/devpad", sha("bbb1"), "2026-12-05T08:00:00Z", "chore: bump"),
	github("f0rbit/pulse", sha("ccc1"), "2026-12-05T07:00:00Z", "feat: ingest"),
	github("f0rbit/hackertui", sha("9993"), "2026-12-04T10:00:00Z", "release: multi-source feeds", [18, 1]),
	github("f0rbit/devpad", sha("ddd1"), "2026-12-03T12:00:00Z", "feat: graph"),
	github("acme/widgets", sha("eee2"), "2026-11-20T15:00:00Z", "feat: knob"),
	github("acme/widgets", sha("eee1"), "2026-11-20T14:00:00Z", "feat: dial"),
	github("acme/widgets", sha("aaa6"), "2026-11-20T13:00:00Z", "feat: widgets v1", [2, 2]),
	github("f0rbit/devpad", sha("fff1"), "2026-11-10T11:00:00Z", "init"),
];
