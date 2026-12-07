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
	const wranglerProject = () => files("app", { "wrangler.jsonc": "{}", "server/x.ts": "", "migrations/0001.sql": "" });
	const blockedWith = (equivalent: string) => ({
		block: true,
		reason: expect.stringMatching(new RegExp(`^BLOCKED \\(cloudflare-cli\\): Run \`${equivalent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\` instead\\. Use the \`cf\` CLI`)),
	});

	test.each([
		["wrangler deploy", "cf deploy"],
		["npx wrangler dev", "cf dev"],
		["pnpm exec wrangler types --env-interface CloudflareEnv", "cf workers types"],
		["bunx wrangler versions upload", "cf workers versions create"],
		["yarn wrangler triggers deploy", "cf workers triggers deploy"],
		["npx wrangler tail my-worker", "cf observability tail --worker <WORKER> (turn on Workers Logs for the Worker first)"],
		["npx wrangler secret put API_KEY --name my-worker", "cf workers secrets update <NAME> --worker <WORKER>"],
		["wrangler secret list", "cf workers secrets list --worker <WORKER>"],
		["pnpm exec wrangler d1 migrations apply db --remote --env prod", "cf d1 migrations apply <DATABASE_ID> --dir migrations (for the local database of a Wrangler project, add --local --persist-to .wrangler/state)"],
		["npx wrangler d1 execute db --command 'select 1'", "cf d1 query <DATABASE_ID> --sql <SQL> (remote), or cf d1 raw <DATABASE_ID> --local --persist-to .wrangler/state (local)"],
		["npx -y wrangler@4 kv namespace list", "cf kv namespaces"],
		["pnpm --filter web wrangler r2 bucket create b", "cf r2 buckets"],
		["npm exec wrangler -- whoami", "cf whoami"],
		["pnpm dlx wrangler@4 rollback", "cf workers deployments create"],
		["wrangler --env prod deploy", "cf deploy"],
		["npx wrangler -c wrangler.jsonc kv namespace list", "cf kv namespaces"],
	])("blocks %s and names %s", async (command, equivalent) => {
		expect(await bash(command)).toEqual(blockedWith(equivalent));
	});

	test("points an unmapped subcommand to cf cli search", async () => {
		expect(await bash("wrangler hyperdrive list")).toEqual({
			block: true,
			reason: expect.stringMatching(/^BLOCKED \(cloudflare-cli\): Find the `cf` command with `cf cli search "<task>"`\. /),
		});
	});

	test.each([
		"pnpm exec wrangler types --env-interface CloudflareEnv",
		"npx wrangler dev .output/server/index.mjs --assets .output/public",
		"wrangler build",
		"wrangler deploy --env preview",
		"npx wrangler versions upload",
		"wrangler triggers deploy",
	])("allows the project command %s in a Wrangler project", async (command) => {
		expect(await bash(command, join(wranglerProject(), "server"))).toBeUndefined();
	});

	test.each([
		["pnpm exec wrangler d1 migrations apply db --local", "cf d1 migrations apply"],
		["npx wrangler tail my-worker", "cf observability tail"],
		["npx wrangler secret put API_KEY", "cf workers secrets update"],
	])("blocks the resource command %s in a Wrangler project", async (command, equivalent) => {
		expect(await bash(command, wranglerProject())).toMatchObject({ reason: expect.stringContaining(`Run \`${equivalent}`) });
	});

	test("blocks project commands in a cf project", async () => {
		const dir = files("cf", { "cloudflare.config.ts": "", "wrangler.jsonc": "{}" });
		expect(await bash("npx wrangler deploy", dir)).toEqual(blockedWith("cf deploy"));
	});

	test.each(["npx wrangler d1 export db --output dump.sql", "wrangler d1 export db --remote --output x.sql"])("allows %s, which cf lacks", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});

	test.each(["cf kv namespaces list", "pnpm run deploy", "pnpm run cf-typegen", "cat wrangler.jsonc", "grep -r wrangler .", "echo wrangler", "npx wrangler --version", "npx wrangler --version 2>&1"])("allows %s", async (command) => {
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

describe("branch-name", () => {
	test.each([
		"git checkout -b Feature_Login",
		"git switch -c fix/this-is-a-very-long-branch-name-for-a-small-fix",
		"git switch --create=WIP",
		"git -C repo branch hotFix",
		"git worktree add -b my_branch ../x",
		"wt -C repo switch --create Add-Thing --no-cd",
		"wt switch -c 'two words'",
	])("blocks %s", async (command) => {
		expect(await bash(command)).toEqual(blockedBy("branch-name"));
	});

	test.each([
		"git checkout -b fix/empty-names",
		"git switch -c feat/pi-eval",
		"git switch main",
		"git checkout README.md",
		"git branch -d Old_Branch",
		"git branch --list",
		"git branch -m Old new-name",
		"git worktree add ../x main",
		"wt switch --create chore/remove-onmax-skills --base origin/main --no-cd",
		"wt switch existing",
		'git switch -c "$BRANCH"',
	])("allows %s", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});

	test("names the bad branch in the reason", async () => {
		expect(await bash("git checkout -b Bad_Name")).toMatchObject({ reason: expect.stringContaining("`Bad_Name` is not lowercase") });
	});
});

describe("attach", () => {
	test.each([
		'gh pr create --title "feat: x" --body "Before ![shot](.pr-shots/a.png)"',
		'gh issue comment 3 -b "![v](demo.mp4)"',
		'gh pr edit 7 --body "![a](a.png) ![b](<b.png>)" --attach a.png',
		'gh pr review 7 --comment -b "![a](a.png)"',
	])("blocks %s", async (command) => {
		expect(await bash(command)).toEqual(blockedBy("attach"));
	});

	test("reads --body-file relative to the directory and names the missing flag", async () => {
		files("", { "body.md": "## Summary\n\n![after](shots/after.png)\n" });
		expect(await bash('gh pr create --title "feat: x" --body-file body.md')).toMatchObject({ reason: expect.stringContaining("Add `--attach shots/after.png`.") });
		expect(await bash('gh pr create --title "feat: x" --body-file body.md --attach shots/after.png')).toBeUndefined();
	});

	test.each([
		'gh pr create --title "feat: x" --body "![shot](a.png)" --attach a.png',
		'gh pr create --title "feat: x" --body "![shot](a.png)" --attach=a.png',
		'gh pr comment 1 --body "![badge](https://img.shields.io/x.svg) and [link](notes.md)"',
		'gh pr view 7 --json body',
		'gh pr create --body "$BODY"',
		"gh pr create --body-file - <<EOF\n![x](x.png)\nEOF",
	])("allows %s", async (command) => {
		expect(await bash(command)).toBeUndefined();
	});
});

describe("commit-secrets", () => {
	const repo = (content: Record<string, string>, stage = true) => {
		const dir = files("repo", content);
		const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e", ...args], { cwd: dir });
		git("init", "-q");
		writeFileSync(join(dir, "README.md"), "x\n");
		git("add", "README.md");
		git("commit", "-q", "--no-verify", "-m", "chore: init");
		for (const [name, text] of Object.entries(content)) writeFileSync(join(dir, name), text);
		if (stage) git("add", "-A");
		return dir;
	};

	test.each([
		["a GitHub token", `token = "ghp_${"a".repeat(36)}"\n`],
		["a private key", "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n"],
		["an AWS access key", "AKIAABCDEFGHIJKLMNOP\n"],
		["an Anthropic API key", `KEY=sk-ant-${"x".repeat(30)}\n`],
	])("blocks a commit that adds %s", async (kind, text) => {
		const dir = repo({ "config.ts": text });
		expect(await bash('git commit -m "feat: add config"', dir)).toEqual({
			block: true,
			reason: expect.stringContaining(`BLOCKED (commit-secrets): The commit adds ${kind} in config.ts.`),
		});
	});

	test("checks tracked changes that git commit -a would include", async () => {
		const dir = repo({ "README.md": `ghp_${"b".repeat(36)}\n` }, false);
		expect(await bash('git commit -am "docs: x"', dir)).toEqual(blockedBy("commit-secrets"));
		expect(await bash('git commit -m "docs: x"', dir)).toBeUndefined();
	});

	test.each([
		['token = process.env.GITHUB_TOKEN\n'],
		['example = "sk_test_example"\n'],
		[`placeholder = "<token>"\n`],
	])("allows %j", async (text) => {
		const dir = repo({ "config.ts": text });
		expect(await bash('git commit -m "feat: add config"', dir)).toBeUndefined();
	});

	test("allows git commit outside a repository", async () => {
		expect(await bash('git commit -m "feat: x"')).toBeUndefined();
	});
});
