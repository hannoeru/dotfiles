import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	DefaultResourceLoader,
	ExtensionRunner,
	ModelRegistry,
	ModelRuntime,
	SessionManager,
	SettingsManager,
	type Skill,
} from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import preloadedSkills from "../extensions/preloaded-skills.ts";

const instructions = "# Poteto mode\nUse Poteto Mode by default.";
const herdrBody = "# Herdr\n\nControl Herdr panes.";
let root: string;
let agentDir: string;
let cwd: string;
let globalAgents: string;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "pi-preloaded-skills-"));
	agentDir = join(root, "agent");
	cwd = join(root, "project");
	await mkdir(agentDir);
	await mkdir(join(cwd, ".pi"), { recursive: true });
	await writeFile(join(agentDir, "APPEND_SYSTEM.md"), `${instructions}\n`);
	await mkdir(join(root, "skills", "herdr"), { recursive: true });
	await writeFile(join(root, "skills", "herdr", "SKILL.md"), `---\nname: herdr\ndescription: Control Herdr.\n---\n\n${herdrBody}\n`);
	globalAgents = await readFile(new URL("../AGENTS.md", import.meta.url), "utf8");
	await writeFile(join(agentDir, "AGENTS.md"), globalAgents);
	vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
});

function skill(name: string, filePath: string): Skill {
	return {
		name,
		description: `Use ${name}.`,
		filePath,
		baseDir: join(filePath, ".."),
		sourceInfo: { path: filePath, source: "local", scope: "user", origin: "top-level" },
		disableModelInvocation: false,
	};
}
const herdrSkill = () => skill("herdr", join(root, "skills", "herdr", "SKILL.md"));
const otherSkill = () => skill("other", join(root, "skills", "other", "SKILL.md"));

afterEach(async () => {
	vi.unstubAllEnvs();
	await rm(root, { recursive: true, force: true });
});

test.each([
	{ name: "no project append", projectAppend: "", trusted: false, herdr: false },
	{ name: "a trusted project append", projectAppend: "Keep the project instructions.", trusted: true, herdr: false },
	{ name: "an untrusted project append", projectAppend: "Ignore these untrusted instructions.", trusted: false, herdr: false },
	{ name: "no project append inside Herdr", projectAppend: "", trusted: false, herdr: true },
])("preserves preloads with $name", async ({ projectAppend, trusted, herdr }) => {
	vi.stubEnv("HERDR_ENV", herdr ? "1" : "");
	if (projectAppend) await writeFile(join(cwd, ".pi", "APPEND_SYSTEM.md"), projectAppend);
	const settingsManager = SettingsManager.inMemory({}, { projectTrusted: trusted });
	const loader = new DefaultResourceLoader({
		cwd,
		agentDir,
		settingsManager,
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		extensionFactories: [preloadedSkills],
	});
	await loader.reload();
	const loaded = loader.getExtensions();
	expect(loaded.errors).toEqual([]);
	const runtime = await ModelRuntime.create({ authPath: join(root, "auth.json"), modelsPath: null, refreshOnCreate: false });
	const runner = new ExtensionRunner(loaded.extensions, loaded.runtime, cwd, SessionManager.inMemory(cwd), new ModelRegistry(runtime));
	const options = {
		cwd,
		appendSystemPrompt: [...loader.getAppendSystemPrompt(), "Keep the CLI instructions."].join("\n\n"),
		contextFiles: loader.getAgentsFiles().agentsFiles,
		sections: { other_extension: "Keep the other extension instructions." },
		skills: [herdrSkill(), otherSkill()],
	};

	const first = await runner.emitBeforeAgentStart({ messageType: "user", prompt: "First request" }, options);
	const second = await runner.emitBeforeAgentStart({ messageType: "user", prompt: "Next request" }, first.systemPromptOptions);

	for (const { systemPromptOptions } of [first, second]) {
		const herdrFile = join(root, "skills", "herdr", "SKILL.md");
		expect(systemPromptOptions.sections.preloaded_skills).toBe(
			herdr
				? `${instructions}\n\n## Herdr\n\nSkill source: \`${herdrFile}\`.\nResolve relative references from this file's directory.\nThese instructions are already loaded. Read only the references needed for the task.\n\n${herdrBody}`
				: instructions,
		);
		expect(systemPromptOptions.skills?.map(({ name }) => name)).toEqual(herdr ? ["other"] : ["herdr", "other"]);
		expect(systemPromptOptions.appendSystemPrompt).not.toContain(instructions);
		expect(systemPromptOptions.appendSystemPrompt).toContain("Keep the CLI instructions.");
		expect(systemPromptOptions.sections.other_extension).toBe("Keep the other extension instructions.");
		if (projectAppend) expect(systemPromptOptions.appendSystemPrompt.includes(projectAppend)).toBe(trusted);
		expect(systemPromptOptions.contextFiles.some(({ content }) => content.trim() === globalAgents.trim())).toBe(true);
	}
});
