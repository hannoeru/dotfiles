import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function preloadedSkills(pi: ExtensionAPI): void {
	const agentDir = getAgentDir();
	const instructions = readFileSync(join(agentDir, "APPEND_SYSTEM.md"), "utf8").trim();
	const preloaded =
		process.env.HERDR_ENV === "1"
			? `${instructions}\n\n${readFileSync(join(agentDir, "HERDR_SKILL.md"), "utf8").trim()}`
			: instructions;

	pi.on("before_agent_start", ({ systemPromptOptions }) => {
		systemPromptOptions.appendSystemPrompt = systemPromptOptions.appendSystemPrompt.replace(instructions, "").trim();
		systemPromptOptions.sections.preloaded_skills = preloaded;
	});
}
