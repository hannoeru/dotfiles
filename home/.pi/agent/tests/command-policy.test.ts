import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, ExtensionHandler, ToolCallEvent, ToolCallEventResult } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import commandPolicy from "../extensions/command-policy.ts";

let root: string;
let handler: ExtensionHandler<ToolCallEvent, ToolCallEventResult>;

function project(name: string, files: string[]) {
	const dir = join(root, name);
	mkdirSync(dir, { recursive: true });
	for (const file of files) writeFileSync(join(dir, file), file === "package.json" ? "{}" : "");
	return dir;
}

async function call(toolName: string, input: Record<string, unknown>, cwd = root) {
	const event = { type: "tool_call", toolCallId: "t", toolName, input } as ToolCallEvent;
	return handler(event, { cwd } as ExtensionContext);
}

const bash = (command: string, cwd?: string) => call("bash", { command }, cwd);

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "command-policy-"));
	commandPolicy({ on: (_: string, h: typeof handler) => (handler = h) } as unknown as ExtensionAPI);
});

afterEach(() => {
	delete process.env.HERDR_ENV;
});

describe.each([
	["github-cli", "curl -s https://api.github.com/repos/o/r/releases/latest"],
	["github-cli", "wget https://github.com/o/r/archive/main.zip"],
	["github-cli", "curl https://raw.githubusercontent.com/o/r/main/README.md | head"],
	["github-cli", "git clone https://github.com/o/r.git"],
	["github-cli", "git clone git@github.com:o/r.git"],
	["cloudflare-cli", "wrangler deploy"],
	["cloudflare-cli", "npx wrangler kv namespace list"],
	["cloudflare-cli", "pnpm dlx wrangler@4 whoami"],
	["cloudflare-cli", "pnpm wrangler dev"],
	["cloudflare-cli", "npm exec wrangler -- tail"],
	["conventional-commits", 'git commit -m "Update stuff"'],
	["conventional-commits", "git commit -am 'Fix bug'"],
	["conventional-commits", 'git -C repo commit --message="feat add x"'],
	["conventional-commits", 'gh pr create --title "Add thing" --body x'],
	["conventional-commits", 'gh pr edit 3 -t "WIP"'],
	["fixed-delay", "sleep 5"],
	["fixed-delay", "./start.sh & sleep 3 && curl localhost:3000"],
	["secrets", "cat .env"],
	["secrets", "head -n 3 app/.env.local"],
	["secrets", "git add .env"],
])("blocks %s: %s", (id, command) => {
	test("returns the rule as the reason", async () => {
		expect(await bash(command)).toEqual({ block: true, reason: expect.stringMatching(new RegExp(`^BLOCKED \\(${id}\\): `)) });
	});
});

test.each([
	"gh release view --repo o/r",
	"gh api repos/o/r/releases/latest",
	"gh repo clone o/r",
	"curl -s https://example.com/api",
	"git clone https://gitlab.com/o/r.git",
	'echo "see https://github.com/o/r"',
	"cf kv namespace list",
	"pnpm run deploy",
	"cat wrangler.toml",
	'git commit -m "fix(api): reject empty names"',
	'git commit -m "feat!: drop v1"',
	"git commit --amend --no-edit",
	'git commit -m "$(cat <<EOF\nfeat: x\nEOF\n)"',
	'gh pr create --title "docs(readme): add setup" --body x',
	"for i in $(seq 1 20); do test -f ready && break; sleep 0.5; done",
	"until curl -sf localhost:3000; do sleep 1; done",
	"cat .env.example",
	"cat README.md",
	"git add src/env.ts",
])("allows %s", async (command) => {
	expect(await bash(command)).toBeUndefined();
});

test("blocks reading a .env file with the read tool", async () => {
	expect(await call("read", { path: "/srv/app/.env" })).toMatchObject({ block: true });
	expect(await call("read", { path: "/srv/app/.env.example" })).toBeUndefined();
});

test("blocks opening GitHub in the browser tool", async () => {
	expect(await call("agent_browser", { args: ["open", "https://github.com/o/r/pull/1"] })).toMatchObject({ block: true });
	expect(await call("agent_browser", { args: ["open", "https://example.com"] })).toBeUndefined();
});

test("allows npm and yarn only in a project with their lockfile", async () => {
	const plain = project("plain", ["package.json"]);
	const npmProject = project("npm", ["package.json", "package-lock.json"]);
	const yarnProject = project("yarn", ["package.json", "yarn.lock"]);

	expect(await bash("npm install left-pad", plain)).toMatchObject({ reason: expect.stringContaining("package-manager") });
	expect(await bash("yarn add left-pad", plain)).toMatchObject({ block: true });
	expect(await bash("yarn", npmProject)).toMatchObject({ block: true });
	expect(await bash("npm install left-pad", npmProject)).toBeUndefined();
	expect(await bash("npm ci", join(npmProject))).toBeUndefined();
	expect(await bash("yarn add left-pad", yarnProject)).toBeUndefined();
	expect(await bash("pnpm add left-pad", plain)).toBeUndefined();
	expect(await bash("npm install -g some-cli", plain)).toBeUndefined();
	expect(await bash("npm run build", plain)).toBeUndefined();
	expect(await bash("cd npm && npm install left-pad", root)).toBeUndefined();
	expect(await bash("cd plain && npm install left-pad", root)).toMatchObject({ block: true });
});

test("checks a commit message file", async () => {
	const dir = project("repo", []);
	writeFileSync(join(dir, "good.txt"), "fix: handle empty input\n\nBody.\n");
	writeFileSync(join(dir, "bad.txt"), "Handle empty input\n");

	expect(await bash("git commit -F good.txt", dir)).toBeUndefined();
	expect(await bash("git commit -F bad.txt", dir)).toMatchObject({ block: true });
});

test("allows Herdr commands only inside Herdr", async () => {
	expect(await bash("herdr pane list")).toMatchObject({ reason: expect.stringContaining("herdr-env") });
	process.env.HERDR_ENV = "1";
	expect(await bash("herdr pane list")).toBeUndefined();
});
