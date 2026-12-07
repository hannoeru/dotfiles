import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

function renderSkill(title: string, filePath: string): string {
	const body = readFileSync(filePath, "utf8").replace(/^---\n[\s\S]*?\n---\n/, "").trim();
	return [
		`## ${title}`,
		`Skill source: \`${filePath}\`.\nResolve relative references from this file's directory.\nThese instructions are already loaded. Read only the references needed for the task.`,
		body,
	].join("\n\n");
}

export default function preloadedSkills(pi: ExtensionAPI): void {
	const instructions = readFileSync(join(getAgentDir(), "APPEND_SYSTEM.md"), "utf8").trim();

	let herdr: string | undefined;

	pi.on("before_agent_start", ({ systemPromptOptions }) => {
		systemPromptOptions.appendSystemPrompt = systemPromptOptions.appendSystemPrompt.replace(instructions, "").trim();
		if (process.env.HERDR_ENV === "1") {
			const skill = systemPromptOptions.skills?.find(({ name }) => name === "herdr");
			if (skill) herdr ??= renderSkill("Herdr", skill.filePath);
			systemPromptOptions.skills = systemPromptOptions.skills?.filter(({ name }) => name !== "herdr" || !herdr);
		}
		systemPromptOptions.sections.preloaded_skills = herdr ? `${instructions}\n\n${herdr}` : instructions;
	});
}
