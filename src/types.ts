/// <reference types="astro/client" />

import type { FeedItem, HistoryItem, OtherItem } from "./lib/activity";

export type { Project } from "@devpad/api";

export type ActivityWindow = { items: FeedItem[]; complete: boolean; reaches: string /* UTC YYYY-MM-DD */ };

/** All history. `reaches` is null when complete, else the oldest UTC day read. */
export type HistoryWindow = {
	commits: HistoryItem[];
	others: OtherItem[];
	complete: boolean;
	reaches: string | null;
};

/** `complete: false` means part of the source failed; `fetched_at` is when the oldest part was read (epoch ms). */
export type Loaded<T> = { value: T; complete: boolean; fetched_at: number };

export const PROJECT_VISIBILITY = {
	PUBLIC: "PUBLIC",
	PRIVATE: "PRIVATE",
	HIDDEN: "HIDDEN",
	ARCHIVED: "ARCHIVED",
	DRAFT: "DRAFT",
	DELETED: "DELETED",
} as const;

// eslint-disable-next-line @typescript-eslint/naming-convention -- companion type shares the const's name deliberately (const-object + derived-union-type pattern)
export type PROJECT_VISIBILITY = (typeof PROJECT_VISIBILITY)[keyof typeof PROJECT_VISIBILITY];

export const BLOG_GROUP = {
	DEVTO: "devto",
	DEV: "dev",
};

export type BlogGroup = (typeof BLOG_GROUP)[keyof typeof BLOG_GROUP];

export type Post = {
	slug: string;
	group: BlogGroup;
	title: string;
	description: string;
	published: boolean;
	url?: string;
	published_at: string;
	tag_list: string[];
	content: string;
	/** devpad's internal project ids (`Project.id`), empty for dev.to posts. */
	project_ids: string[];
};
