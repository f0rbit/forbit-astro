export type Now = {
	/** When it was written, UTC YYYY-MM-DD. */
	date: string;
	text: string;
};

/** The "now" line on home. `null` hides it. */
export const now: Now | null = null;
