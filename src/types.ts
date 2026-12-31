/// <reference types="astro/client" />

import type { FeedItem } from "./lib/activity";

export type { Project } from "@devpad/api";

export type ActivityWindow = { items: FeedItem[]; complete: boolean; reaches: string /* UTC YYYY-MM-DD */ };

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

export const SKILL = {
	JAVA: "Java",
	SQL: "SQL",
	PHP: "PHP",
	GAMEMAKER: "GameMaker",
	SCRATCH: "Scratch",
	JAVASCIPRT: "JavaScript",
	HTML: "HTML",
	CSS: "CSS",
	LEADERSHIP: "Leadership",
	DEPLOYMENT: "Deployment",
	AWS: "AWS",
	AGILE: "Agile",
};

export const SKILL_EVENT_TYPE = {
	BEGIN: "BEGIN",
	LEARN: "LEARN",
	MASTER: "MASTER",
};

export type Skill = (typeof SKILL)[keyof typeof SKILL];

export type SkillEventType = (typeof SKILL_EVENT_TYPE)[keyof typeof SKILL_EVENT_TYPE];

export type SkillEvent = { skill: Skill; events: SkillEventType[] };

export const AWARD_TYPE = {
	CERTIFICATE: "Certifcation",
	EDUCATION: "Education",
	AWARD: "Award",
};

export type AwardType = (typeof AWARD_TYPE)[keyof typeof AWARD_TYPE];

export type Award = { type: AwardType; title: string; description?: string };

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
