import { ok, err } from "@devpad/api";
import type { ProfileTimelineResponse } from "@devpad/api";
import type { Result, ProviderError } from "./types";
import type { ActivityWindow } from "../types";
import { to_window, type MediaTimelineParams, type MediaTimelineProvider } from "./media-timeline";

export class InMemoryMediaTimelineProvider implements MediaTimelineProvider {
	response: ProfileTimelineResponse = {
		meta: {
			profile_id: "profile-test",
			profile_slug: "public-timeline",
			profile_name: "public timeline",
			generated_at: "2026-01-01T00:00:00.000Z",
			has_more: false,
			next_before: null,
		},
		data: { groups: [] },
	};
	calls: MediaTimelineParams[] = [];
	failures: Set<string> = new Set();

	async fetch(params: MediaTimelineParams): Promise<Result<ActivityWindow, ProviderError>> {
		this.calls.push(params);
		if (this.failures.has("fetch")) return err({ code: "forced_failure", message: "fetch forced failure" });
		return ok(to_window(params.since, this.response.meta, this.response.data.groups));
	}
}
