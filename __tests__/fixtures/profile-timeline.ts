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

const pull_request = (
	repo: string,
	number: number,
	timestamp: string,
	title: string,
	commits: { sha: string; message: string }[],
) => ({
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
		state: "merged",
		action: "merged",
		head_ref: "feat/x",
		base_ref: "main",
		commit_shas: commits.map((c) => c.sha),
		merge_commit_sha: null,
		commits: commits.map((c) => ({ ...c, url: `https://github.com/${repo}/commit/${c.sha}` })),
	},
});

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
					pull_request("f0rbit/devpad", 10, "2026-12-05T10:00:00Z", "feat: media timeline", [
						{ sha: "aaaa0001aaaa0001aaaa0001aaaa0001aaaa0001", message: "feat: provider\n\nlong body" },
						{ sha: "aaaa0002aaaa0002aaaa0002aaaa0002aaaa0002", message: "fix: mapper" },
					]),
					commit_group("f0rbit/devpad", "2026-12-05", [
						commit("f0rbit/devpad", "bbbb0002bbbb0002bbbb0002bbbb0002bbbb0002", "2026-12-05T09:00:00Z", "docs: notes"),
						commit("f0rbit/devpad", "bbbb0001bbbb0001bbbb0001bbbb0001bbbb0001", "2026-12-05T08:00:00Z", "chore: bump"),
					]),
					commit("f0rbit/pulse", "cccc0001cccc0001cccc0001cccc0001cccc0001", "2026-12-05T07:00:00Z", "feat: ingest"),
				],
			},
			{
				date: "2026-12-03",
				items: [
					commit_group("f0rbit/devpad", "2026-12-03", [
						commit("f0rbit/devpad", "dddd0001dddd0001dddd0001dddd0001dddd0001", "2026-12-03T12:00:00Z", "feat: graph"),
					]),
				],
			},
			{
				date: "2026-11-20",
				items: [
					commit_group("acme/widgets", "2026-11-20", [
						commit("acme/widgets", "eeee0002eeee0002eeee0002eeee0002eeee0002", "2026-11-20T15:00:00Z", "feat: knob"),
						commit("acme/widgets", "eeee0001eeee0001eeee0001eeee0001eeee0001", "2026-11-20T14:00:00Z", "feat: dial"),
					]),
					pull_request("acme/widgets", 2, "2026-11-20T13:00:00Z", "feat: widgets v1", []),
				],
			},
			{
				date: "2026-11-10",
				items: [
					commit_group("f0rbit/devpad", "2026-11-10", [
						commit("f0rbit/devpad", "ffff0001ffff0001ffff0001ffff0001ffff0001", "2026-11-10T11:00:00Z", "init"),
					]),
				],
			},
		],
	},
};

const ms = (iso: string) => Date.parse(iso);

const github = (repo: string, sha: string, iso: string, title: string): FeedItem => {
	const [owner, project] = repo.split("/");
	return {
		category: "GITHUB",
		date: ms(iso),
		title,
		permalink: `https://github.com/${repo}/commit/${sha}`,
		sha,
		project,
		owner,
	};
};

/** What `to_feed_items` must produce from PROFILE_TIMELINE_RAW: forbit's flat feed, newest first. */
export const EXPECTED_FEED_ITEMS: FeedItem[] = [
	{
		category: "PULL_REQUEST",
		date: ms("2026-12-05T10:00:00Z"),
		title: "feat: media timeline",
		permalink: "https://github.com/f0rbit/devpad/pull/10",
		project: "devpad",
		owner: "f0rbit",
		commits: [
			{
				category: "GITHUB",
				date: ms("2026-12-05T10:00:00Z"),
				title: "feat: provider",
				permalink: "https://github.com/f0rbit/devpad/commit/aaaa0001aaaa0001aaaa0001aaaa0001aaaa0001",
				sha: "aaaa0001aaaa0001aaaa0001aaaa0001aaaa0001",
				project: "devpad",
				owner: "f0rbit",
			},
			{
				category: "GITHUB",
				date: ms("2026-12-05T10:00:00Z"),
				title: "fix: mapper",
				permalink: "https://github.com/f0rbit/devpad/commit/aaaa0002aaaa0002aaaa0002aaaa0002aaaa0002",
				sha: "aaaa0002aaaa0002aaaa0002aaaa0002aaaa0002",
				project: "devpad",
				owner: "f0rbit",
			},
		],
	},
	github("f0rbit/devpad", "bbbb0002bbbb0002bbbb0002bbbb0002bbbb0002", "2026-12-05T09:00:00Z", "docs: notes"),
	github("f0rbit/devpad", "bbbb0001bbbb0001bbbb0001bbbb0001bbbb0001", "2026-12-05T08:00:00Z", "chore: bump"),
	github("f0rbit/pulse", "cccc0001cccc0001cccc0001cccc0001cccc0001", "2026-12-05T07:00:00Z", "feat: ingest"),
	github("f0rbit/devpad", "dddd0001dddd0001dddd0001dddd0001dddd0001", "2026-12-03T12:00:00Z", "feat: graph"),
	github("acme/widgets", "eeee0002eeee0002eeee0002eeee0002eeee0002", "2026-11-20T15:00:00Z", "feat: knob"),
	github("acme/widgets", "eeee0001eeee0001eeee0001eeee0001eeee0001", "2026-11-20T14:00:00Z", "feat: dial"),
	{
		category: "PULL_REQUEST",
		date: ms("2026-11-20T13:00:00Z"),
		title: "feat: widgets v1",
		permalink: "https://github.com/acme/widgets/pull/2",
		project: "widgets",
		owner: "acme",
		commits: [],
	},
	github("f0rbit/devpad", "ffff0001ffff0001ffff0001ffff0001ffff0001", "2026-11-10T11:00:00Z", "init"),
];
