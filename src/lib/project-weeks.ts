import type { Post, Project } from "../types";
import {
	commit_events,
	events_for_repo,
	repo_weeks,
	weekly_trace,
	type FeedItem,
	type HeadlineKind,
	type RepoWeek,
} from "./activity";
import { format_date, plural } from "./time";

export const PROJECT_WEEKS = 6;
const WEEK_ROWS = 20;
const RECENT_DAYS = 90;
const HOUR_MS = 60 * 60 * 1000;

export type ProjectRecent = { date: number; headline?: string; trace: number[] };

function recent_for(project: Project, items: FeedItem[], today: string): ProjectRecent | undefined {
	const events = project.repo_url ? events_for_repo(items, project.repo_url) : [];
	const week = repo_weeks(events, today).at(0);
	const since = Date.parse(today) - RECENT_DAYS * 24 * HOUR_MS;
	if (!week || week.rows[0].date < since) return undefined;
	return { date: week.rows[0].date, headline: week.headline?.text, trace: weekly_trace(events, today) };
}

/** `recent`: active in the last 90 days, latest first. `rest`: every other project, by name. */
export function index_rows(projects: Project[], items: FeedItem[], today: string) {
	const by_name = projects.toSorted((a, b) => a.name.localeCompare(b.name));
	const rows = by_name.map((project) => ({ project, recent: recent_for(project, items, today) }));
	return {
		recent: rows
			.flatMap(({ project, recent }) => (recent ? [{ project, recent }] : []))
			.toSorted((a, b) => b.recent.date - a.recent.date),
		rest: rows.filter((row) => !row.recent).map((row) => row.project),
	};
}

/** Bars for a 156x32 viewBox with its baseline at y=31. Empty weeks draw nothing. */
export function trace_path(counts: number[]): string {
	const peak = Math.max(1, ...counts);
	return counts
		.map((count, week) => {
			const height = Math.max(2, Math.round((count / peak) * 29));
			return count ? `M${(1 + week * 3).toString()} 31V${(31 - height).toString()}` : "";
		})
		.join("");
}

const KIND_LABELS: Record<HeadlineKind, string | null> = {
	release: "release",
	pr: "pull request",
	feature: "feature",
	fix: "fix",
	other: null,
};

export function week_label({ headline, breaking }: RepoWeek): string {
	if (!headline) return "";
	return [KIND_LABELS[headline.kind], headline.scope, breaking && "breaking change"].filter(Boolean).join(" · ");
}

/** The rows a week shows, and a summary that owns up to any it leaves out. */
export function week_rows(week: RepoWeek): { rows: FeedItem[]; summary: string } {
	const rows = week.rows.slice(0, WEEK_ROWS);
	const total = plural(week.commits, "commit");
	const capped = rows.length < week.rows.length;
	return { rows, summary: capped ? `${commit_events(rows).length.toString()} of ${total}` : total };
}

export type Chapter = { at: number; week: RepoWeek } | { at: number; post: Post };

export const post_chapter = (post: Post) => ({ at: Date.parse(post.published_at), post });

/** Posts from within the shown weeks sit among them by date; `older` ones are left for the writing section. */
export function interleave(weeks: RepoWeek[], posts: Post[]): { chapters: Chapter[]; older: Post[] } {
	const oldest = weeks.at(-1);
	const since = oldest ? Date.parse(oldest.start) : Infinity;
	const is_recent = (post: Post) => Date.parse(post.published_at) >= since;
	const chapters: Chapter[] = [
		...weeks.map((week) => ({ at: Date.parse(week.start), week })),
		...posts.filter(is_recent).map(post_chapter),
	];
	return { chapters: chapters.toSorted((a, b) => b.at - a.at), older: posts.filter((post) => !is_recent(post)) };
}

/** "2024–25", or one year. */
export function year_range(posts: Post[]): string {
	const years = posts.map((post) => new Date(post.published_at).getUTCFullYear());
	const first = Math.min(...years).toString();
	const last = Math.max(...years).toString();
	if (first === last) return first;
	return `${first}–${first.slice(0, 2) === last.slice(0, 2) ? last.slice(2) : last}`;
}

type Freshness = { complete: boolean; reaches: string; fetched_at: number };

/** What the reader must know about activity that is partial or over an hour old. */
export function activity_note({ complete, reaches, fetched_at }: Freshness, now_ms: number): string {
	const covered = complete ? "" : `activity covers ${format_date(reaches)} – ${format_date(now_ms)}`;
	const time = new Date(fetched_at).toISOString().slice(11, 16);
	const stale = now_ms - fetched_at > HOUR_MS ? `activity as of ${format_date(fetched_at)}, ${time} UTC` : "";
	return [covered, stale].filter(Boolean).join(" · ");
}
