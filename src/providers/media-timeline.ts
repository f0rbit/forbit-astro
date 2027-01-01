import { ok, err } from "@devpad/api";
import type { ApiClient, DateGroup, ProfileTimelineResponse } from "@devpad/api";
import type { Result, ProviderError } from "./types";
import type { ActivityWindow, HistoryWindow } from "../types";
import { to_feed_items, to_history } from "../lib/activity";
import { make_devpad_client, to_provider_error, type DevpadClientConfig } from "./devpad";

export type MediaTimelineParams = { since: string };

export type MediaTimelineProvider = {
	fetch(params: MediaTimelineParams): Promise<Result<ActivityWindow, ProviderError>>;
	/** Everything there is. Slow. */
	history(): Promise<Result<HistoryWindow, ProviderError>>;
};

export const TIMELINE_PAGE_LIMIT = 500;
export const TIMELINE_MAX_PAGES = 3;
// A safety stop only, below the 50 subrequests a Worker may make.
export const HISTORY_MAX_PAGES = 40;
const HISTORY_TIMEOUT_MS = 20_000;

type MediaTimelineConfig = DevpadClientConfig & {
	profile: string;
	page_limit?: number;
	max_pages?: number;
	history_max_pages?: number;
};

type Walk = { client: ApiClient; query: { since?: string; limit?: number }; max_pages: number };
type PageState = { meta: ProfileTimelineResponse["meta"]; groups: DateGroup[]; pages: number };

// devpad never splits a date across pages and `next_before` is exclusive, so a cursor still
// ahead of `since` is also the oldest date that was read in full.
export function to_window(since: string, meta: PageState["meta"], groups: DateGroup[]): ActivityWindow {
	const cursor = meta.has_more ? meta.next_before : null;
	const short = cursor !== null && cursor > since ? cursor : null;
	return { items: to_feed_items(groups), complete: short === null, reaches: short ?? since };
}

export function to_history_window(meta: PageState["meta"], groups: DateGroup[]): HistoryWindow {
	const cursor = meta.has_more ? meta.next_before : null;
	return { ...to_history(groups), complete: cursor === null, reaches: cursor };
}

export class HttpMediaTimelineProvider implements MediaTimelineProvider {
	private readonly client: ApiClient;
	private readonly patient_client: ApiClient;

	constructor(private readonly config: MediaTimelineConfig) {
		this.client = make_devpad_client(config);
		this.patient_client = make_devpad_client({ ...config, timeout_ms: HISTORY_TIMEOUT_MS });
	}

	async fetch({ since }: MediaTimelineParams): Promise<Result<ActivityWindow, ProviderError>> {
		const query = { since, limit: this.config.page_limit ?? TIMELINE_PAGE_LIMIT };
		const max_pages = this.config.max_pages ?? TIMELINE_MAX_PAGES;
		const state = await this.walk({ client: this.client, query, max_pages });
		return state.ok ? ok(to_window(since, state.value.meta, state.value.groups)) : state;
	}

	// No `limit`: devpad then answers with everything at once, and it rebuilds the whole
	// timeline for every page it is asked for. The cursor is still followed if it sends one.
	async history(): Promise<Result<HistoryWindow, ProviderError>> {
		const max_pages = this.config.history_max_pages ?? HISTORY_MAX_PAGES;
		const state = await this.walk({ client: this.patient_client, query: {}, max_pages });
		return state.ok ? ok(to_history_window(state.value.meta, state.value.groups)) : state;
	}

	private async page({ client, query }: Walk, before?: string) {
		return await client.media.profiles.timeline(this.config.profile, before ? { ...query, before } : query);
	}

	// Walks `meta.next_before` until `since` is covered, bounded by max_pages. A failure after
	// the first page keeps what was already read: older history missing beats an empty timeline.
	private async walk(walk: Walk): Promise<Result<PageState, ProviderError>> {
		const first = await this.page(walk);
		if (!first.ok) return err(to_provider_error(first.error));
		return ok(await this.follow(walk, { meta: first.value.meta, groups: first.value.data.groups, pages: 1 }));
	}

	private async follow(walk: Walk, state: PageState): Promise<PageState> {
		const { has_more, next_before } = state.meta;
		const { since } = walk.query;
		const done = !has_more || next_before === null || (since !== undefined && next_before <= since);
		if (done || state.pages >= walk.max_pages) return state;
		const next = await this.page(walk, next_before);
		if (!next.ok) {
			console.warn("TIMELINE: later page failed, keeping earlier pages", next.error.message);
			return state;
		}
		return await this.follow(walk, {
			meta: next.value.meta,
			groups: [...state.groups, ...next.value.data.groups],
			pages: state.pages + 1,
		});
	}
}
