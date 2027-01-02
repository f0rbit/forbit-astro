import { describe, expect, test } from "bun:test";
import type { Post, Project } from "../../src/types";
import { repo_weeks, type FeedItem } from "../../src/lib/activity";
import {
	activity_note,
	index_rows,
	interleave,
	trace_path,
	week_label,
	week_rows,
	year_range,
} from "../../src/lib/project-weeks";
import { series_title } from "../../src/utils";

const TODAY = "2026-12-30";

const commit = (date: string, title: string, repo = "f0rbit/devpad", sha = `${date}-${title}`): FeedItem => ({
	sha,
	title,
	repo,
	permalink: `https://github.com/${repo}/commit/${sha}`,
	date: Date.parse(date),
});

// Only the fields the helpers read.
const project = (name: string, repo_url: string | null): Project => {
	const fields = { name, repo_url };
	return fields as Project;
};

const post = (published_at: string): Post => {
	const fields = { published_at, slug: published_at };
	return fields as Post;
};

describe("index_rows", () => {
	const projects = [
		project("zeta", null),
		project("older", "https://github.com/f0rbit/older"),
		project("Alpha", "https://github.com/f0rbit/quiet"),
		project("devpad", "https://github.com/f0rbit/devpad"),
	];
	const items = [commit("2026-12-29", "feat: canvas"), commit("2026-11-01", "chore: bump", "f0rbit/older")];
	const { recent, rest } = index_rows(projects, items, TODAY);

	test("orders recent work by latest commit and the rest by name", () => {
		expect(recent.map((row) => row.project.name)).toEqual(["devpad", "older"]);
		expect(rest.map((found) => found.name)).toEqual(["Alpha", "zeta"]);
	});

	test("drops a project from recent work after 90 days", () => {
		const at = (date: string) => index_rows(projects, [commit(date, "feat: a")], TODAY).recent.length;
		expect([at("2026-10-01"), at("2026-09-30")]).toEqual([1, 0]);
	});

	test("headlines the latest week, and says nothing for maintenance", () => {
		expect(recent.map((row) => row.recent.headline)).toEqual(["canvas", undefined]);
	});
});

test("trace_path scales bars to the busiest week and skips empty ones", () => {
	expect(trace_path([0, 10, 0, 5])).toBe("M4 31V2M10 31V16");
	expect(trace_path([0, 0])).toBe("");
});

describe("weeks", () => {
	const busy = Array.from({ length: 23 }, (_, n) => commit("2026-12-29", `fix: ${n.toString()}`));

	test("caps rows and says how many of the total are shown", () => {
		const [week] = repo_weeks(busy, TODAY);
		expect(week_rows(week).rows).toHaveLength(20);
		expect(week_rows(week).summary).toBe("20 of 23 commits");
	});

	test("labels kind, scope and breaking changes", () => {
		const [week] = repo_weeks([commit("2026-12-29", "feat(pipelines)!: gates")], TODAY);
		expect(week_label(week)).toBe("feature · pipelines · breaking change");
		expect(week_rows(week).summary).toBe("1 commit");
	});

	test("posts within the shown weeks are interleaved, older ones kept back", () => {
		const weeks = repo_weeks([commit("2026-12-29", "feat: b"), commit("2026-12-15", "feat: a")], TODAY);
		const { chapters, older } = interleave(weeks, [post("2026-12-22T00:00:00Z"), post("2025-12-27T00:00:00Z")]);
		expect(chapters.map((chapter) => ("post" in chapter ? "post" : chapter.week.start))).toEqual([
			"2026-12-28",
			"post",
			"2026-12-14",
		]);
		expect(older.map((entry) => entry.slug)).toEqual(["2025-12-27T00:00:00Z"]);
	});

	test("without weeks every post is writing", () => {
		expect(interleave([], [post("2026-12-22T00:00:00Z")]).older).toHaveLength(1);
	});
});

test("series_title drops the series prefix and leaves the wording alone", () => {
	expect(series_title("devpad #7 - Decoupling API")).toBe("Decoupling API");
	expect(series_title("Convergence")).toBe("Convergence");
});

test("year_range", () => {
	expect(year_range([post("2025-12-27"), post("2024-03-21")])).toBe("2024–25");
	expect(year_range([post("2025-12-27")])).toBe("2025");
});

test("activity_note speaks up only for partial or old activity", () => {
	const now = Date.parse("2026-12-30T12:00:00Z");
	const fresh = { complete: true, reaches: "2025-12-30", fetched_at: now };
	expect(activity_note(fresh, now)).toBe("");
	expect(activity_note({ ...fresh, complete: false, reaches: "2026-06-01" }, now)).toBe(
		"activity covers 01 Jun 2026 – 30 Dec 2026",
	);
	expect(activity_note({ ...fresh, fetched_at: now - 2 * 60 * 60 * 1000 }, now)).toBe(
		"activity as of 30 Dec 2026, 10:00 UTC",
	);
});
