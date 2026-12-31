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
export const WEEK_ROWS = 20;
const HOUR_MS = 60 * 60 * 1000;

export type ProjectRecent = { date: number; summary: string; trace: number[] };
export type IndexRow = { project: Project; recent?: ProjectRecent };

function recent_for(project: Project, items: FeedItem[], today: string): ProjectRecent | undefined {
	const events = project.repo_url ? events_for_repo(items, project.repo_url) : [];
	const week = repo_weeks(events, today).at(0);
	if (!week) return undefined;
	return {
		date: week.rows[0].date,
		summary: week.headline?.text ?? plural(week.commits, "commit"),
		trace: weekly_trace(events, today),
	};
}

/** Projects with observed activity first, latest first; the rest by name. */
export function index_rows(projects: Project[], items: FeedItem[], today: string): IndexRow[] {
	return projects
		.map((project) => ({ project, recent: recent_for(project, items, today) }))
		.toSorted((a, b) => (b.recent?.date ?? 0) - (a.recent?.date ?? 0) || a.project.name.localeCompare(b.project.name));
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

const post_chapter = (post: Post) => ({ at: Date.parse(post.published_at), post });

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

/** "devpad #7 - Title" becomes "#7 · Title" inside its own series list. */
export function series_subject(title: string, number: number): string {
	return `#${number.toString()} · ${title.replace(/^.*?#\d+\s*[-–:]\s*/, "")}`;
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
