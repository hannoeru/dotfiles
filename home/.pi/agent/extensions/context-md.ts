import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export function contextMdFiles(cwd: string) {
	const found: string[] = [];
	for (let dir = cwd; ; dir = dirname(dir)) {
		const file = join(dir, "CONTEXT.md");
		if (existsSync(file)) found.unshift(file);
		if (existsSync(join(dir, ".git")) || dirname(dir) === dir) return found;
	}
}

export default function contextMd(pi: ExtensionAPI): void {
	pi.on("before_agent_start", ({ systemPromptOptions }) => {
		const loaded = new Set(systemPromptOptions.contextFiles.map(({ path }) => path));
		for (const path of contextMdFiles(systemPromptOptions.cwd)) {
			if (!loaded.has(path)) systemPromptOptions.contextFiles.push({ path, content: readFileSync(path, "utf8") });
		}
	});
}
