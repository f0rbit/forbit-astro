export type NoticeCopy = {
	title: string;
	text: string;
	href: string;
	link: string;
	label?: string;
	/** Temporarily unavailable, as opposed to empty or absent. */
	failure?: boolean;
	/** The notice is the page's only heading. */
	display?: boolean;
};

const unavailable = { label: "temporarily unavailable", failure: true };

export const NOTICES = {
	not_found: {
		label: "404",
		title: "page not found",
		text: "There’s nothing at this address.",
		href: "/",
		link: "back to home →",
		display: true,
	},
	posts: {
		...unavailable,
		title: "Posts couldn’t load.",
		text: "The writing archive isn’t responding. Try again later.",
		href: "/",
		link: "back to home →",
	},
	projects: {
		...unavailable,
		title: "Projects couldn’t load.",
		text: "The project catalogue isn’t responding. Try again later.",
		href: "https://github.com/f0rbit",
		link: "browse GitHub ↗",
	},
	activity: {
		...unavailable,
		title: "Activity couldn’t load.",
		text: "Commit history isn’t responding. Try again later.",
		href: "https://github.com/f0rbit",
		link: "view GitHub ↗",
	},
} satisfies Record<string, NoticeCopy>;
