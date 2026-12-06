import type { Result } from "@devpad/api";
import type { DevpadProvider } from "./devpad";
import type { DevtoProvider } from "./devto";
import type { MediaTimelineProvider } from "./media-timeline";

export type { Result };

export type ProviderError = { code: string; message: string };

export type AppProviders = {
	devpad: DevpadProvider;
	devto: DevtoProvider;
	mediaTimeline: MediaTimelineProvider;
};
