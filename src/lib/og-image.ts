import { ImageResponse } from "workers-og";
import type { ProviderError, Result } from "../providers/types";
import type { Post, Project } from "../types";
import { cache_control } from "./http";
import { format_date } from "./time";

// The image renderer reads neither CSS variables nor `oklch()`: these are the library's dark tokens in sRGB.
const COLOR = {
	bg: "#17181f", // --bg oklch(21% 0.015 280)
	rule: "#32313d", // --border-card oklch(32% 0.02 290)
	fg: "#ffffff", // --fg oklch(100% 0 0)
	muted: "#cdccda", // --fg-muted oklch(85% 0.02 290)
	subtle: "#adacba", // --fg-subtle oklch(75% 0.02 290)
} as const;

const FONT_HOST = "https://fonts.gstatic.com/s/inter/v20/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVu";
const FONTS = [[400, "LyfMZg"] as const, [700, "FuYMZg"] as const];

// public/favicon.png reduced to its art, 22x32 cells, doubled so every cell stays square.
/** The image beside the name on every card, as a data URI. */
const MARK =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACwAAABACAYAAABhspUgAAAACXBIWXMAAAPoAAAD6AG1e1JrAAACKklEQVRo3u2aMUsDMRTH810cXQrF3VmnOkk3EVycSmdHEVRcXFwcO/YDuHTyM9xaxLXf4QzR/8E98/p/OU9oci38IGkuya/Nu7z0qKvr2vWBf9UpdJ4nW+HPt4dOQMCXA3W1MNGIVwtnYnDCmigV36y/SRUfjHBfosnigxM2izJ+xJtxN2sXpXhhtn2dTSaB6XQamM1mAWt77yGxc8Krp/OtYEBfDqA+Ho1aYIkhCFg7xvNlFyN/YcOrdXiRoSHFG0Fje3JIZCfMUiPbzlCXyATxq30wwi9XR1vBgL4ceDw9DLDEoIknHzezF/aTbwUDQhTinVPyXpiIp4aGZDUfB5aXBwGM68suRv7Cxyd3UayhYQ0VKYp6k/rnYxejXGHAtjfUAYRkXYr2HhLZCt/cvreQx82/it4/Vy4G5itPOPXhniauwcYrVxgdfLmF79Ti4noZYD9O5XES178uPgJeKgquK0dYikIIaMKoW0NHjqMJS/F8hTVR1LF0EvZBtHYNTTjyhWQqLEVRR0cpIsW169iSW6/PX5htY3LJmTDrrwnLEKExnJ2wdjOkhoQ28V5YimsiqcLs/eEIWyfUEohVTAsVrV85wl1DgqVadt3whNl2xEKCpeDhCrODuiZsFWLbV/nC1kQAYe2DWbc1601bnjBbMk1Yu+nY4Yf9VCpHWG5r2s2Suq1ZQ0f7gvIV1h6kaClaG5AJWds1UfrkZ+eFu/7p87+h/27ddeEvylTuVAJB+WAAAAAASUVORK5CYII=";

export type OgElement = {
	type: string;
	props: { style?: Record<string, string | number>; children?: OgElement[] | string; [key: string]: unknown };
};

export type Card = { title: string; kicker?: string; description?: string };

const box = (style: Record<string, string | number>, children: OgElement[] | string): OgElement => ({
	type: "div",
	props: { style: { display: "flex", ...style }, children },
});

const column = { flexDirection: "column" } as const;
const clamp = (lines: number) => ({ display: "block", lineClamp: lines, wordBreak: "break-word" });

const title_size = (title: string): number => {
	if (title.length <= 24) return 96;
	if (title.length <= 48) return 80;
	return title.length <= 80 ? 64 : 52;
};

function header(): OgElement {
	const mark: OgElement = { type: "img", props: { src: MARK, width: 44, height: 64 } };
	const name = box({ fontSize: 32, fontWeight: 700, letterSpacing: "-0.055em" }, "forbit");
	const rule = `1px solid ${COLOR.rule}`;
	return box({ justifyContent: "space-between", alignItems: "center", paddingBottom: 28, borderBottom: rule }, [
		box({ alignItems: "center", gap: 16 }, [mark, name]),
		box({ fontSize: 24, color: COLOR.subtle }, "forbit.dev"),
	]);
}

/** Text goes in as element children, never as an HTML string, so the renderer has nothing to parse or escape. */
export function og_card({ title, kicker, description }: Card): OgElement {
	const size = title_size(title);
	const body = [
		...(kicker ? [box({ fontSize: 24, color: COLOR.subtle, marginBottom: 20 }, kicker)] : []),
		box({ ...clamp(3), fontSize: size, lineHeight: 1.08, letterSpacing: "-0.048em" }, title),
		...(description
			? [box({ ...clamp(2), fontSize: 30, lineHeight: 1.45, color: COLOR.muted, marginTop: 24 }, description)]
			: []),
	];
	return box(
		{
			...column,
			justifyContent: "space-between",
			width: "100%",
			height: "100%",
			padding: "64px 80px",
			backgroundColor: COLOR.bg,
			color: COLOR.fg,
			fontFamily: "Inter",
		},
		[header(), box(column, body)],
	);
}

export const default_card: Card = {
	title: "software engineer, brisbane.",
	description: "aspiring artist & writer",
};

export const project_card = (project: Pick<Project, "name" | "description">): Card => ({
	kicker: "project",
	title: project.name,
	description: project.description ?? undefined,
});

export const post_card = (post: Pick<Post, "title" | "description" | "published_at">): Card => ({
	kicker: `writing · ${format_date(post.published_at)}`,
	title: post.title,
	description: post.description,
});

type Font = { name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" };

const load_font = async ([weight, file]: (typeof FONTS)[number]): Promise<Font | null> => {
	const response = await fetch(`${FONT_HOST}${file}.ttf`);
	if (!response.ok) return null;
	return { name: "Inter", data: await response.arrayBuffer(), weight, style: "normal" };
};

// Only a full set is kept, and as data rather than a promise: a Worker request can't await another's I/O.
let loaded_fonts: Font[] | undefined;

async function load_fonts(): Promise<Font[] | undefined> {
	if (loaded_fonts) return loaded_fonts;
	const results: (Font | null)[] = await Promise.all(FONTS.map(load_font)).catch(() => []);
	const fonts = results.filter((font) => font !== null);
	if (fonts.length !== FONTS.length) {
		console.error("og: fonts failed to load");
		return undefined;
	}
	loaded_fonts = fonts;
	return fonts;
}

export async function og_response(card: Card, max_age = 86400): Promise<Response> {
	const fonts = await load_fonts();
	if (!fonts) return no_card(503);
	// oxlint-disable-next-line typescript/no-explicit-any -- workers-og's ImageResponse element type doesn't line up with our OgElement, deferred (lint-adoption scope only)
	return new ImageResponse(og_card(card) as any, {
		width: 1200,
		height: 630,
		fonts,
		headers: { "Cache-Control": cache_control(max_age) },
	});
}

export const no_card = (status: 404 | 503): Response =>
	new Response(null, { status, headers: { "Cache-Control": cache_control(0, { failed: true }) } });

/** The card for an item from a public list. `render` is a parameter so tests can run without the rasterizer. */
export async function item_response<T>(
	found: Result<T | undefined, ProviderError>,
	to_card: (item: T) => Card,
	render: (card: Card, max_age: number) => Promise<Response> = og_response,
): Promise<Response> {
	if (!found.ok) return no_card(503);
	if (found.value === undefined) return no_card(404);
	return await render(to_card(found.value), 3600);
}
