import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, ExtensionHandler, ToolCallEvent, ToolCallEventResult } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import commandPolicy, { RULES } from "../extensions/command-policy.ts";

let root: string;
let handler: ExtensionHandler<ToolCallEvent, ToolCallEventResult>;

function files(dir: string, names: Record<string, string>) {
	for (const [name, content] of Object.entries(names)) {
		mkdirSync(join(root, dir, name, ".."), { recursive: true });
		writeFileSync(join(root, dir, name), content);
	}
	return join(root, dir);
}

async function call(toolName: string, input: Record<string, unknown>, cwd = root) {
	const event = { type: "tool_call", toolCallId: "t", toolName, input } as ToolCallEvent;
	return handler(event, { cwd } as ExtensionContext);
}

const bash = (command: string, cwd?: string) => call("bash", { command }, cwd);
const blockedBy = (id: string) => ({ block: true, reason: expect.stringMatching(new RegExp(`^BLOCKED \\(${id}\\): `)) });

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "command-policy-"));
	vi.stubEnv("HERDR_ENV", "");
	commandPolicy({ on: (_: string, h: typeof handler) => (handler = h) } as unknown as ExtensionAPI);
});

afterEach(() => {
	vi.unstubAllEnvs();
	rmSync(root, { recursive: true, force: true });
});

test("states the rule in the block reason", async () => {
	const rule = RULES.find(({ id }) => id === "fixed-delay");
	expect(await bash("sleep 5")).toEqual({ block: true, reason: `BLOCKED (fixed-delay): ${rule?.rule}` });
});

describe("github-cli", () => {
	test.each([
		"curl -s https://api.github.com/repos/o/r/releases/latest",
		"wget https://github.com/o/r/archive/main.zip",
		"curl https://raw.githubusercontent.com/o/r/main/README.md | head",
		"curl https://github.com?x=1",
		"curl github.com/o/r",
		"git clone https://github.com/o/r.git",
		"git clone git@github.com:o/r.git",
		"git -c k=v clone https://github.com/o/r",
		'echo "$(curl https://github.com/o/r)"',
		"echo \"`wget https://github.com/o/r`\"",
		"env FOO=1 /usr/bin/curl https://github.com/o/r",
		"bash -c 'curl https://github.com/o/r'",
	])("blocks %s", async (command) => {
		expect(await bash(command)).toEqual(blockedBy("github-cli"));
	});

	test.each([
		"gh release view --repo o/r",
		"gh api repos/o/r/releases/latest",
		"gh repo clone o/r",
		"curl -s https://example.com/api",
		"curl https://docs.github.com/en/rest",
		"curl https://www.githubstatus.com/api/v2/status.json",
		"git clone https://gitlab.com/o/r.git",
		"git clone https://mirror.example.com/github.com/o/r.git",
		'echo "see https://github.com/o/r"',
	])("allows %s", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});

	test.each([
		["agent_browser", { args: ["open", "https://github.com/o/r/pull/1"] }],
		["agent_browser_code", { code: "await browser({ args: ['open', 'https://github.com/o/r'] })" }],
		["fetch_content", { url: "https://github.com/o/r/pull/1" }],
		["fetch_content", { urls: ["https://example.com", "https://raw.githubusercontent.com/o/r/main/x"] }],
	])("blocks the %s tool on GitHub", async (tool, input) => {
		expect(await call(tool, input)).toEqual(blockedBy("github-cli"));
	});

	test("allows web tools elsewhere and other tools that mention GitHub", async () => {
		expect(await call("fetch_content", { url: "https://example.com" })).toBeUndefined();
		expect(await call("agent_browser", { args: ["open", "https://docs.github.com/en"] })).toBeUndefined();
		expect(await call("memory_write", { text: "see https://github.com/o/r" })).toBeUndefined();
	});
});

describe("cloudflare-cli", () => {
	test.each([
		"wrangler deploy",
		"npx wrangler kv namespace list",
		"npx -y wrangler@4 whoami",
		"bunx wrangler deploy",
		"pnpm dlx wrangler@4 whoami",
		"pnpm wrangler dev",
		"pnpm --filter web wrangler deploy",
		"pnpm -C web wrangler deploy",
		"yarn wrangler deploy",
		"npm exec wrangler -- deploy",
	])("blocks %s outside a Wrangler project", async (command) => {
		expect(await bash(command)).toEqual(blockedBy("cloudflare-cli"));
	});

	test("blocks Wrangler in a cf project", async () => {
		const dir = files("cf", { "cloudflare.config.ts": "", "wrangler.toml": "" });
		expect(await bash("npx wrangler deploy", dir)).toEqual(blockedBy("cloudflare-cli"));
	});

	test.each([
		"npx wrangler tail my-worker",
		"npx wrangler secret put API_KEY --name my-worker",
	])("allows %s, which cf lacks", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});

	test.each([
		"pnpm exec wrangler types --env-interface CloudflareEnv",
		"npx wrangler dev",
		"pnpm exec wrangler d1 migrations apply db --local",
		"wrangler deploy",
	])("allows %s in a Wrangler project", async (command) => {
		const dir = files("app", { "wrangler.jsonc": "{}", "server/x.ts": "" });
		expect(await bash(command, join(dir, "server"))).toBeUndefined();
	});

	test.each(["cf kv namespace list", "pnpm run deploy", "cat wrangler.toml", "grep -r wrangler .", "echo wrangler"])("allows %s", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});
});

describe("package-manager", () => {
	beforeEach(() => {
		files("plain", { "package.json": "{}" });
		files("npm", { "package.json": "{}", "package-lock.json": "{}" });
		files("shrink", { "package.json": "{}", "npm-shrinkwrap.json": "{}" });
		files("yarn", { "package.json": "{}", "yarn.lock": "" });
		files("pnpm", { "package.json": "{}", "pnpm-lock.yaml": "" });
		files("mono", { "package.json": '{"workspaces":["packages/*"]}', "package-lock.json": "{}", "packages/a/package.json": "{}" });
		files("bare", {});
	});

	test.each([
		["npm install left-pad", "plain"],
		["npm --loglevel silent install left-pad", "plain"],
		["npm install left-pad", "pnpm"],
		["npm install left-pad", "bare"],
		["yarn add left-pad", "plain"],
		["yarn", "npm"],
		["npm install left-pad", "yarn"],
		["npm install --prefix ../plain left-pad", "npm"],
	])("blocks %s in %s", async (command, dir) => {
		expect(await bash(command, join(root, dir))).toEqual(blockedBy("package-manager"));
	});

	test.each([
		["npm install left-pad", "npm"],
		["npm ci", "npm"],
		["npm install left-pad", "shrink"],
		["npm install zod", "mono/packages/a"],
		["npm install --prefix npm left-pad", ""],
		["yarn add left-pad", "yarn"],
		["yarn --version", "npm"],
		["pnpm add left-pad", "plain"],
		["npm install -g some-cli", "plain"],
		["npm run build", "plain"],
		["cd npm && npm install left-pad", ""],
		["(cd npm && npm ci); pnpm add x", ""],
	])("allows %s in %s", async (command, dir) => {
		expect(await bash(command, join(root, dir))).toBeUndefined();
	});

	test("does not carry a cd out of a subshell", async () => {
		expect(await bash("(cd npm && npm ci); npm install x", join(root))).toEqual(blockedBy("package-manager"));
		expect(await bash("cd plain && npm install x", root)).toEqual(blockedBy("package-manager"));
	});
});

describe("conventional-commits", () => {
	test.each([
		'git commit -m "Update stuff"',
		'git commit -m"Fix bug"',
		"git commit -am 'Fix bug'",
		'git commit -m "Feat: add x"',
		"git commit -m 'Update `README`'",
		'git -C repo commit --message="feat add x"',
		'gh pr create --title "Add thing" --body x',
		'gh pr create --title="Add thing"',
		'gh pr create -R o/r -t "Add thing"',
		"gh pr edit 3 -tWIP",
		'gh pr merge 7 --squash --subject "Add thing"',
	])("blocks %s", async (command) => {
		expect(await bash(command)).toEqual(blockedBy("conventional-commits"));
	});

	test.each([
		'git commit -m "fix(api): reject empty names"',
		'git commit -m "feat!: drop v1"',
		"git commit --amend --no-edit",
		'git commit -m "$(cat <<EOF\nUpdate x\nEOF\n)"',
		"git commit -m $(cat msg.txt)",
		'git commit -m "$MSG"',
		"git commit -F - <<EOF\nUpdate x\nEOF",
		'gh pr create --title "docs(readme): add setup" --body x',
		"gh pr create --fill",
		'gh pr merge 7 --squash --subject "fix: x"',
		"gh pr view 7 --json title -t '{{.title}}'",
		'gh issue create --title "Crash on start" --body x',
	])("allows %s", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});

	test("checks a commit message file relative to git -C", async () => {
		const dir = files("repo", { "good.txt": "fix: handle empty input\n\nBody.\n", "bad.txt": "Handle empty input\n" });
		files("", { "good.txt": "Not conventional\n" });
		expect(await bash("git commit -F good.txt", dir)).toBeUndefined();
		expect(await bash("git commit --file=bad.txt", dir)).toEqual(blockedBy("conventional-commits"));
		expect(await bash("git -C repo commit -F good.txt", root)).toBeUndefined();
	});
});

describe("fixed-delay", () => {
	test.each([
		"sleep 5",
		"./start.sh & sleep 3 && curl localhost:3000",
		"/bin/sleep 5",
		"sleep 10; while false; do :; done",
		"for f in a b; do echo $f; done; sleep 30",
		'bash -c "sleep 5"; cat ready.txt',
	])("blocks %s", async (command) => {
		expect(await bash(command)).toEqual(blockedBy("fixed-delay"));
	});

	test.each([
		"for i in $(seq 1 20); do test -f ready && break; sleep 0.5; done",
		"until curl -sf localhost:3000; do sleep 1; done",
		"timeout 60 sh -c 'until test -f x; do sleep 1; done'",
		"sh -c 'while ! test -f ready; do sleep 1; done'",
		"while true; do if test -f x; then break; fi; sleep 1; done",
	])("allows the polling loop %s", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});
});

describe("secrets", () => {
	test.each([
		"cat .env",
		"head -n 3 app/.env.local",
		"grep -v '^#' .env",
		"sed -n p .env",
		"awk 1 .env",
		"cut -d= -f1 .env",
		"less .env",
		"bat .ENV",
		"cat .env*",
		"cp .env /tmp/x",
		"cat < .env",
		'echo "$(cat .env)"',
		"git add .env",
	])("blocks %s", async (command) => {
		expect(await bash(command)).toEqual(blockedBy("secrets"));
	});

	test.each([
		"cat .env.example",
		"cat .env.sample .env.template .env.dist",
		"cat .env.vault",
		"ls -la .env",
		"rm .env",
		"cat > .env <<EOF\nA=1\nEOF",
		'echo "A=1" >> .env',
		"cat README.md",
		"git add src/env.ts",
	])("allows %s", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});

	test("blocks staging an untracked .env with git add -A or a directory", async () => {
		const dir = files("repo", { "app/.env": "A=1\n", "app/x.ts": "", "src/y.ts": "" });
		execFileSync("git", ["init", "-q"], { cwd: dir });
		expect(await bash("git add -A", dir)).toEqual(blockedBy("secrets"));
		expect(await bash("git add .", dir)).toEqual(blockedBy("secrets"));
		expect(await bash("git add app", dir)).toEqual(blockedBy("secrets"));
		expect(await bash("git add src", dir)).toBeUndefined();
		writeFileSync(join(dir, ".gitignore"), ".env\n");
		expect(await bash("git add -A", dir)).toBeUndefined();
	});

	test("blocks the read and grep tools on .env files", async () => {
		expect(await call("read", { path: "/srv/app/.env" })).toEqual(blockedBy("secrets"));
		expect(await call("grep", { pattern: "KEY", path: ".env.local" })).toEqual(blockedBy("secrets"));
		expect(await call("read", { path: "/srv/app/.env.example" })).toBeUndefined();
	});
});

describe("herdr-env", () => {
	test("blocks Herdr commands outside Herdr", async () => {
		expect(await bash("herdr pane list")).toEqual(blockedBy("herdr-env"));
		expect(await bash("HERDR_ENV=1 herdr pane list")).toEqual(blockedBy("herdr-env"));
	});

	test("allows Herdr commands inside Herdr", async () => {
		vi.stubEnv("HERDR_ENV", "1");
		expect(await bash("herdr pane list")).toBeUndefined();
	});
});
