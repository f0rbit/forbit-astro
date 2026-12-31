/** Authored links between devpad posts and projects, for posts whose `project_ids` can't express them. */

export type Series = {
	name: string;
	/** The project's URL name (`Project.project_id`), not its database id. */
	project: string;
	/** devpad post slugs, in reading order. */
	slugs: string[];
};

export const SERIES: Series[] = [
	{
		name: "devpad",
		project: "devpad",
		slugs: Array.from({ length: 8 }, (_, part) => `devpad-redesign-${(part + 1).toString()}`),
	},
];

/** Post slug to project URL name. These show under the project but are not part of a series. */
export const RELATED: Partial<Record<string, string>> = {
	"rescoping-devpad": "devpad",
	"todo-tracker-javascript": "todo-tracker",
	"todo-tracker-typescript": "todo-tracker",
};
