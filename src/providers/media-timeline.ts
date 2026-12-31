import { ok, err } from "@devpad/api";
import type { ApiClient, DateGroup, ProfileTimelineResponse } from "@devpad/api";
import type { Result, ProviderError } from "./types";
import type { ActivityWindow } from "../types";
import { to_feed_items } from "../lib/activity";
import { make_devpad_client, to_provider_error, type DevpadClientConfig } from "./devpad";

export type MediaTimelineParams = { since: string };

export type MediaTimelineProvider = {
	fetch(params: MediaTimelineParams): Promise<Result<ActivityWindow, ProviderError>>;
};

export const TIMELINE_PAGE_LIMIT = 500;
export const TIMELINE_MAX_PAGES = 3;

type MediaTimelineConfig = DevpadClientConfig & { profile: string; page_limit?: number; max_pages?: number };

type PageState = { meta: ProfileTimelineResponse["meta"]; groups: DateGroup[]; pages: number };

// devpad never splits a date across pages and `next_before` is exclusive, so a cursor still
// ahead of `since` is also the oldest date that was read in full.
export function to_window(since: string, meta: PageState["meta"], groups: DateGroup[]): ActivityWindow {
	const cursor = meta.has_more ? meta.next_before : null;
	const short = cursor !== null && cursor > since ? cursor : null;
	return { items: to_feed_items(groups), complete: short === null, reaches: short ?? since };
}

export class HttpMediaTimelineProvider implements MediaTimelineProvider {
	private readonly client: ApiClient;

	constructor(private readonly config: MediaTimelineConfig) {
		this.client = make_devpad_client(config);
	}

	// Walks `meta.next_before` until `since` is covered, bounded by max_pages. A failure after
	// the first page keeps what was already read: older history missing beats an empty timeline.
	async fetch(params: MediaTimelineParams): Promise<Result<ActivityWindow, ProviderError>> {
		const first = await this.page(params.since, undefined);
		if (!first.ok) return err(to_provider_error(first.error));
		const state = await this.follow(params.since, {
			meta: first.value.meta,
			groups: first.value.data.groups,
			pages: 1,
		});
		return ok(to_window(params.since, state.meta, state.groups));
	}

	private async page(since: string, before: string | undefined) {
		const limit = this.config.page_limit ?? TIMELINE_PAGE_LIMIT;
		return await this.client.media.profiles.timeline(
			this.config.profile,
			before ? { limit, since, before } : { limit, since },
		);
	}

	private async follow(since: string, state: PageState): Promise<PageState> {
		const { has_more, next_before } = state.meta;
		const done = !has_more || next_before === null || next_before <= since;
		if (done || state.pages >= (this.config.max_pages ?? TIMELINE_MAX_PAGES)) return state;
		const next = await this.page(since, next_before);
		if (!next.ok) {
			console.warn("TIMELINE: later page failed, keeping earlier pages", next.error.message);
			return state;
		}
		return await this.follow(since, {
			meta: next.value.meta,
			groups: [...state.groups, ...next.value.data.groups],
			pages: state.pages + 1,
		});
	}
}
