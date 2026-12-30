import { ok, err } from "@devpad/api";
import type { Result, ProviderError } from "./types";
import type { Project, Post } from "../types";
import type { DevpadProvider } from "./devpad";

export class InMemoryDevpadProvider implements DevpadProvider {
	projects: Project[] = [];
	posts: Post[] = [];
	failures: Set<string> = new Set();

	async listProjects(): Promise<Result<Project[], ProviderError>> {
		if (this.failures.has("listProjects"))
			return err({ code: "forced_failure", message: "listProjects forced failure" });
		return ok(this.projects.slice());
	}

	async listPosts(): Promise<Result<Post[], ProviderError>> {
		if (this.failures.has("listPosts")) return err({ code: "forced_failure", message: "listPosts forced failure" });
		return ok(this.posts.slice());
	}
}
