import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import type { ExtensionAPI, ToolCallEvent } from "@earendil-works/pi-coding-agent";
import { EXPANSION, positionals, programCalls, type ProgramCall } from "./shell/commands.ts";
import { GIT_VALUE_OPTIONS } from "./shell/git.ts";

export type Call = ProgramCall & { cwd: string };

export type Rule = {
	id: string;
	rule: string;
	call?: (call: Call) => boolean | string;
	tool?: (event: ToolCallEvent) => boolean;
};

const HTTP_CLIENTS = new Set(["curl", "wget", "http", "https", "xh"]);
const WEB_TOOLS = new Set(["fetch_content", "agent_browser", "agent_browser_code", "agent_browser_action"]);
const URL_IN_TEXT = /\b(?:[a-z][a-z0-9+.-]*:\/\/|git@)[^\s"'`<>\\]+|\b(?:[\w-]+\.)*github(?:usercontent)?\.com\/[^\s"'`<>\\]*/gi;
const CONVENTIONAL_SUBJECT = /^[a-z]+(?:\([^()\s][^()]*\))?!?: \S/;
const SECRET_FILE = /^\.env(?:\..+)?$/i;
const SECRET_EXAMPLE = /\.(?:example|sample|template|dist|defaults?|vault)$/i;
const SECRET_GLOB = /^\.env[^/]*[*?[]/i;
const NON_READERS = new Set(["ls", "rm", "mv", "touch", "stat", "test", "[", "chmod", "chown", "cd", "echo", "printf", "basename", "dirname", "realpath", "file", "mkdir", "tee", "true", "false"]);
const SECRET_TOOLS = new Set(["read", "grep"]);
const LOCKFILES: [string, string][] = [
	["package-lock.json", "npm"],
	["npm-shrinkwrap.json", "npm"],
	["yarn.lock", "yarn"],
	["pnpm-lock.yaml", "pnpm"],
	["bun.lock", "bun"],
	["bun.lockb", "bun"],
];
const NPM_VALUE_OPTIONS = new Set(["--prefix", "-C", "--loglevel", "-w", "--workspace", "--registry", "--cache", "--userconfig", "--tag"]);
const NPM_INSTALLS = new Set(["install", "i", "in", "ins", "inst", "insta", "instal", "isnt", "add", "ci", "update", "up", "uninstall", "remove", "rm", "un"]);
const YARN_VALUE_OPTIONS = new Set(["--cwd"]);
const YARN_INSTALLS = new Set(["install", "add", "remove", "upgrade", "up"]);
const YARN_INFO = /^(?:-v|--version|-h|--help)$/;
const WRANGLER_RUNNERS: Record<string, { options: Set<string>; via?: Set<string> }> = {
	npx: { options: new Set(["-p", "--package", "-c", "--call"]) },
	pnpx: { options: new Set(["-p", "--package"]) },
	bunx: { options: new Set(["-p", "--package"]) },
	pnpm: { options: new Set(["--filter", "-F", "-C", "--dir"]), via: new Set(["exec", "dlx"]) },
	yarn: { options: new Set(["--cwd"]), via: new Set(["exec", "dlx"]) },
	npm: { options: new Set(["--prefix", "-C", "-w", "--workspace", "-p", "--package"]), via: new Set(["exec", "x"]) },
	bun: { options: new Set(["--cwd"]), via: new Set(["x"]) },
};
const WRANGLER_CONFIGS = ["wrangler.json", "wrangler.jsonc", "wrangler.toml"];
const WRANGLER_VALUE_OPTIONS = new Set(["-c", "--config", "-e", "--env", "--name", "--cwd", "--env-file", "--persist-to", "--assets", "--port", "--ip", "--outdir", "--outfile", "--message", "--tag", "--command", "--file", "--binding"]);
const WRANGLER_PROJECT_COMMANDS: Record<string, string> = {
	dev: "cf dev",
	build: "cf build",
	deploy: "cf deploy",
	publish: "cf deploy",
	types: "cf workers types",
	"versions upload": "cf workers versions create",
	"triggers deploy": "cf workers triggers deploy",
};
const WRANGLER_WITHOUT_CF = new Set(["d1 export"]);
const WRANGLER_TO_CF: Record<string, string> = {
	tail: "cf observability tail --worker <WORKER> (turn on Workers Logs for the Worker first)",
	"secret put": "cf workers secrets update <NAME> --worker <WORKER>",
	"secret delete": "cf workers secrets delete <NAME> --worker <WORKER>",
	"secret list": "cf workers secrets list --worker <WORKER>",
	"secret bulk": "cf workers secrets bulk-edit --worker <WORKER>",
	"d1 migrations apply": "cf d1 migrations apply <DATABASE_ID> --dir migrations (for the local database of a Wrangler project, add --local --persist-to .wrangler/state)",
	"d1 migrations list": "cf d1 migrations list <DATABASE_ID> --dir migrations",
	"d1 migrations create": "cf d1 migrations create <MESSAGE> --dir migrations",
	"d1 execute": "cf d1 query <DATABASE_ID> --sql <SQL> (remote), or cf d1 raw <DATABASE_ID> --local --persist-to .wrangler/state (local)",
	"d1 list": "cf d1 list",
	"d1 create": "cf d1 create",
	"d1 delete": "cf d1 delete <DATABASE_ID>",
	"d1 info": "cf d1 get <DATABASE_ID>",
	"d1 time-travel": "cf d1 time-travel",
	"kv namespace": "cf kv namespaces",
	"kv key": "cf kv keys",
	"kv bulk": "cf kv keys bulk-put or cf kv keys bulk-delete",
	"r2 bucket": "cf r2 buckets",
	"r2 object": "cf r2 objects",
	queues: "cf queues",
	"versions list": "cf workers versions list",
	"versions view": "cf workers versions get <VERSION_ID>",
	"versions deploy": "cf workers deployments create",
	deployments: "cf workers deployments",
	rollback: "cf workers deployments create",
	delete: "cf workers delete <WORKER>",
	whoami: "cf whoami",
	login: "cf auth login",
	logout: "cf auth logout",
};

const literal = (word: string) => !word.includes(EXPANSION);

const BRANCH_NAME = /^[a-z0-9]+(?:[-./][a-z0-9]+)*$/;
const BRANCH_MAX = 40;
const MARKDOWN_MEDIA = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?/g;
const GH_BODY_COMMANDS: Record<string, Set<string>> = { issue: new Set(["create", "edit", "comment"]), pr: new Set(["create", "edit", "comment", "review"]) };
const SECRET_PATTERNS: [string, RegExp][] = [
	["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
	["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{50,}/],
	["an Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
	["an OpenAI API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
	["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
	["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
	["a Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
	["a Stripe live key", /\b[sr]k_live_[0-9A-Za-z]{24,}/],
];
const optionValue = (args: string[], names: string[]) => {
	for (let i = 0; i < args.length && args[i] !== "--"; i++) {
		for (const name of names) {
			if (args[i] === name) return args[i + 1];
			if (args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
		}
	}
	return undefined;
};

function nearest(start: string, test: (dir: string) => boolean) {
	for (let dir = start; ; dir = dirname(dir)) {
		if (test(dir)) return dir;
		if (dirname(dir) === dir) return undefined;
	}
}

function hostOf(word: string) {
	const text = word.replaceAll(EXPANSION, "");
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
		try {
			return new URL(text).hostname;
		} catch {
			return undefined;
		}
	}
	return /^[\w.-]+@([\w.-]+):/.exec(text)?.[1] ?? /^((?:[\w-]+\.)+[a-z]{2,})(?:[/:?#]|$)/i.exec(text)?.[1];
}

const isGitHubHost = (host?: string) =>
	host !== undefined && /(?:^|\.)(?:github\.com|githubusercontent\.com)$/i.test(host) && host.toLowerCase() !== "docs.github.com";

function gitParts(args: string[], cwd: string) {
	let dir = cwd;
	let i = 0;
	while (i < args.length && args[i].startsWith("-")) {
		if (args[i] === "-C" && args[i + 1]) dir = resolve(dir, args[i + 1]);
		i += GIT_VALUE_OPTIONS.has(args[i]) ? 2 : 1;
	}
	return { name: args[i], rest: args.slice(i + 1), dir };
}

function wranglerUse({ program, args, cwd }: Call) {
	if (program === "wrangler") return { rest: args, dir: cwd };
	const runner = WRANGLER_RUNNERS[program];
	if (!runner) return undefined;
	const words = positionals(args, runner.options);
	const start = runner.via?.has(words[0]) ? 1 : 0;
	if (!/^wrangler(?:@.*)?$/.test(words[start] ?? "") || (program === "npm" && start === 0)) return undefined;
	const dirOption = optionValue(args, ["-C", "--dir", "--cwd", "--prefix"]);
	const rest = args.slice(args.indexOf(words[start]) + 1);
	return { rest: rest[0] === "--" ? rest.slice(1) : rest, dir: dirOption ? resolve(cwd, dirOption) : cwd };
}

function inWranglerProject(dir: string) {
	const project = nearest(dir, (d) => WRANGLER_CONFIGS.some((f) => existsSync(resolve(d, f))) || existsSync(resolve(d, "cloudflare.config.ts")));
	return project !== undefined && !existsSync(resolve(project, "cloudflare.config.ts"));
}

function projectManager(dir: string) {
	const root = nearest(dir, (d) => LOCKFILES.some(([file]) => existsSync(resolve(d, file))));
	if (!root) return "pnpm";
	return LOCKFILES.find(([file]) => existsSync(resolve(root, file)))?.[1] ?? "pnpm";
}

function createdBranches({ program, args, cwd }: Call): string[] {
	if (program === "wt") {
		const at = args.indexOf("switch");
		if (at === -1) return [];
		const rest = args.slice(at + 1);
		const create = rest.some((arg) => arg === "-c" || arg === "--create");
		return create ? positionals(rest, new Set(["-b", "--base", "-x", "--execute", "--format"])).slice(0, 1) : [];
	}
	if (program !== "git") return [];
	const { name, rest } = gitParts(args, cwd);
	if (name === "checkout") return [optionValue(rest, ["-b", "-B", "--orphan"])].filter((b): b is string => b !== undefined);
	if (name === "switch") return [optionValue(rest, ["-c", "-C", "--create", "--force-create", "--orphan"])].filter((b): b is string => b !== undefined);
	if (name === "worktree" && rest[0] === "add") return [optionValue(rest, ["-b", "-B"])].filter((b): b is string => b !== undefined);
	if (name === "branch" && rest.every((arg) => !arg.startsWith("-") || ["-f", "--force", "--track", "--no-track"].includes(arg))) {
		return positionals(rest, new Set()).slice(0, 1);
	}
	return [];
}

function badBranch(branch: string) {
	if (!literal(branch)) return undefined;
	if (branch.length > BRANCH_MAX) return `\`${branch}\` has ${branch.length} characters.`;
	if (!BRANCH_NAME.test(branch)) return `\`${branch}\` is not lowercase words joined by - or /.`;
	return undefined;
}

function unattachedMedia({ program, args, cwd }: Call): string[] {
	if (program !== "gh") return [];
	const [group, action] = positionals(args, new Set(["-R", "--repo"]));
	if (!GH_BODY_COMMANDS[group]?.has(action)) return [];
	const bodies: string[] = [];
	const body = optionValue(args, ["--body", "-b"]);
	if (body !== undefined && literal(body)) bodies.push(body);
	const file = optionValue(args, ["--body-file", "-F"]);
	if (file !== undefined && file !== "-" && literal(file) && existsSync(resolve(cwd, file))) bodies.push(readFileSync(resolve(cwd, file), "utf8"));
	const attached = new Set(args.flatMap((arg, i) => (arg === "--attach" ? [args[i + 1]] : arg.startsWith("--attach=") ? [arg.slice(9)] : [])));
	return bodies
		.flatMap((text) => [...text.matchAll(MARKDOWN_MEDIA)].map(([, target]) => target))
		.filter((target) => !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("#") && !attached.has(target));
}

function stagedSecret({ program, args, cwd }: Call) {
	if (program !== "git") return undefined;
	const { name, rest, dir } = gitParts(args, cwd);
	if (name !== "commit") return undefined;
	const all = rest.some((arg) => arg === "--all" || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(arg));
	const diffs = [["diff", "--cached"], ...(all ? [["diff"]] : [])];
	for (const diff of diffs) {
		let text: string;
		try {
			text = execFileSync("git", ["-C", dir, ...diff, "-U0", "--no-color", "--no-ext-diff", "--no-prefix"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000, maxBuffer: 64 * 1024 * 1024 });
		} catch {
			continue;
		}
		let file = "";
		for (const line of text.split("\n")) {
			if (line.startsWith("+++ ")) file = line.slice(4);
			else if (line.startsWith("+")) {
				const found = SECRET_PATTERNS.find(([, pattern]) => pattern.test(line));
				if (found) return `The commit adds ${found[0]} in ${file}.`;
			}
		}
	}
	return undefined;
}

function commitSubjects({ program, args, cwd }: Call) {
	if (program === "gh") {
		const [group, action] = positionals(args, new Set(["-R", "--repo"]));
		const flags = action === "merge" ? ["--subject", "-t"] : ["--title", "-t"];
		if (group !== "pr" || !["create", "edit", "merge"].includes(action)) return [];
		const short = args.find((arg) => /^-t./.test(arg));
		const value = optionValue(args, flags) ?? short?.slice(2);
		return value === undefined ? [] : [value];
	}
	if (program !== "git") return [];
	const { name, rest, dir } = gitParts(args, cwd);
	if (name !== "commit") return [];
	for (let i = 0; i < rest.length && rest[i] !== "--"; i++) {
		const arg = rest[i];
		if (arg === "--message" || /^-[a-zA-Z]*m$/.test(arg)) return rest[i + 1] === undefined ? [] : [rest[i + 1]];
		if (arg.startsWith("--message=")) return [arg.slice(10)];
		if (/^-m./.test(arg)) return [arg.slice(2)];
		const file = arg === "--file" || arg === "-F" ? rest[i + 1] : arg.startsWith("--file=") ? arg.slice(7) : undefined;
		if (file !== undefined) {
			const path = resolve(dir, file);
			return file !== "-" && literal(file) && existsSync(path) ? [readFileSync(path, "utf8")] : [];
		}
	}
	return [];
}

const isSecretPath = (path: string) => {
	const name = basename(path.replaceAll(EXPANSION, ""));
	return (SECRET_FILE.test(name) && !SECRET_EXAMPLE.test(name)) || SECRET_GLOB.test(name);
};

function stagesSecret(rest: string[], dir: string) {
	const paths = positionals(rest, new Set(["--chmod", "--pathspec-from-file"]));
	if (paths.some(isSecretPath)) return true;
	const all = rest.some((arg) => arg === "-A" || arg === "--all");
	if (!all && paths.length === 0) return false;
	let untracked: string[];
	try {
		untracked = execFileSync("git", ["-C", dir, "ls-files", "--others", "--exclude-standard", "-z", "--", ":/"], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 5000,
		}).split("\0");
	} catch {
		return false;
	}
	const secrets = untracked.filter((file) => file && isSecretPath(file)).map((file) => resolve(dir, file));
	if (all) return secrets.length > 0;
	return paths.some((path) => {
		const target = resolve(dir, path.replaceAll(EXPANSION, ""));
		return secrets.some((secret) => secret === target || secret.startsWith(target.endsWith(sep) ? target : target + sep));
	});
}

export const RULES: Rule[] = [
	{
		id: "github-cli",
		rule: "Use the GitHub CLI for GitHub: a dedicated `gh` command, `gh api`, or `gh repo clone`. Do not reach github.com or githubusercontent.com with curl, wget, git clone, fetch tools, or a browser. docs.github.com is allowed.",
		call: ({ program, args, cwd }) => {
			if (HTTP_CLIENTS.has(program)) return args.some((arg) => isGitHubHost(hostOf(arg)));
			if (program !== "git") return false;
			const { name, rest } = gitParts(args, cwd);
			return name === "clone" && positionals(rest, new Set(["-b", "--branch", "-o", "--origin", "--depth", "-c", "--config", "--reference"])).some((arg) => isGitHubHost(hostOf(arg)));
		},
		tool: (event) =>
			WEB_TOOLS.has(event.toolName) && [...JSON.stringify(event.input).matchAll(URL_IN_TEXT)].some(([url]) => isGitHubHost(hostOf(url))),
	},
	{
		id: "cloudflare-cli",
		rule: "Use the `cf` CLI for Cloudflare, not Wrangler. Wrangler runs only for what `cf` cannot do: `dev`, `build`, `deploy`, `types`, `versions upload`, and `triggers deploy` in a Wrangler project (wrangler.json, wrangler.jsonc, or wrangler.toml in this directory or a parent, and no cloudflare.config.ts), because `cf` runs project commands only after `cf migrate`; and `d1 export`. `pnpm run` of a project script stays allowed. Sources: https://developers.cloudflare.com/cf/wrangler/ and https://developers.cloudflare.com/cf/wrangler/reference/ (cf 1.0.0-rc.7).",
		call: (call) => {
			const use = wranglerUse(call);
			if (!use) return false;
			const words = positionals(use.rest, WRANGLER_VALUE_OPTIONS);
			if (words.length === 0) return false;
			const paths = [3, 2, 1].map((n) => words.slice(0, n).join(" "));
			if (paths.some((path) => WRANGLER_WITHOUT_CF.has(path))) return false;
			const project = paths.map((path) => WRANGLER_PROJECT_COMMANDS[path]).find(Boolean);
			if (project && inWranglerProject(use.dir)) return false;
			const equivalent = project ?? paths.map((path) => WRANGLER_TO_CF[path]).find(Boolean);
			return equivalent ? `Run \`${equivalent}\` instead.` : 'Find the `cf` command with `cf cli search "<task>"`.';
		},
	},
	{
		id: "package-manager",
		rule: "Install with the package manager of the nearest lockfile in this directory or a parent: npm for package-lock.json or npm-shrinkwrap.json, yarn for yarn.lock, and pnpm for pnpm-lock.yaml or when there is no lockfile.",
		call: ({ program, args, cwd }) => {
			if (args.some((arg) => arg === "-g" || arg === "--global")) return false;
			if (program === "npm") {
				const [first] = positionals(args, NPM_VALUE_OPTIONS);
				const prefix = optionValue(args, ["--prefix", "-C"]);
				return NPM_INSTALLS.has(first) && projectManager(prefix ? resolve(cwd, prefix) : cwd) !== "npm";
			}
			if (program === "yarn") {
				const [first] = positionals(args, YARN_VALUE_OPTIONS);
				const installs = first === undefined ? !args.some((arg) => YARN_INFO.test(arg)) : YARN_INSTALLS.has(first);
				const dir = optionValue(args, ["--cwd"]);
				return installs && projectManager(dir ? resolve(cwd, dir) : cwd) !== "yarn";
			}
			return false;
		},
	},
	{
		id: "conventional-commits",
		rule: "Commit messages, squash subjects, and PR titles follow Conventional Commits: `type(scope): subject`, with a lowercase type, such as `fix(api): reject empty names`.",
		call: (call) =>
			commitSubjects(call).some((text) => literal(text) && !CONVENTIONAL_SUBJECT.test(text.trimStart())),
	},
	{
		id: "fixed-delay",
		rule: "Do not wait with a fixed `sleep`. Wait for an explicit condition: the process exits, or a loop polls a readiness check and sleeps between checks, with a timeout only as a safety limit.",
		call: ({ program, inLoop }) => program === "sleep" && !inLoop,
	},
	{
		id: "secrets",
		rule: "Do not read, print, copy, or stage secret files such as `.env`. Read `.env.example` when it exists. Otherwise, work from the variable names that the code reads, and tell the human which ones to set.",
		call: ({ program, args, cwd }) => {
			if (program === "git") {
				const { name, rest, dir } = gitParts(args, cwd);
				return name === "add" && stagesSecret(rest, dir);
			}
			return !NON_READERS.has(program) && args.some(isSecretPath);
		},
		tool: (event) => {
			const { path } = event.input as { path?: unknown };
			return SECRET_TOOLS.has(event.toolName) && typeof path === "string" && isSecretPath(path);
		},
	},
	{
		id: "herdr-env",
		rule: "Run Herdr commands only inside Herdr (`HERDR_ENV=1`). Outside it, say that Herdr is not available.",
		call: ({ program }) => program === "herdr" && process.env.HERDR_ENV !== "1",
	},
	{
		id: "branch-name",
		rule: `Name a new branch with lowercase words joined by - or /, at most ${BRANCH_MAX} characters, such as \`fix/empty-names\`.`,
		call: (call) => createdBranches(call).map(badBranch).find(Boolean) ?? false,
	},
	{
		id: "attach",
		rule: "Upload each local image or video in a GitHub issue, PR, or comment body with `--attach <path>`, and write `![alt](<path>)` in the body with the same path.",
		call: (call) => {
			const missing = unattachedMedia(call);
			return missing.length ? `Add \`${missing.map((path) => `--attach ${path}`).join(" ")}\`.` : false;
		},
	},
	{
		id: "commit-secrets",
		rule: "Do not commit secrets such as tokens or private keys. Remove the value from the change and read it from the environment or a secret store.",
		call: (call) => stagedSecret(call) ?? false,
	},
];

export function callsWithCwd(script: string, cwd: string): Call[] {
	const changes: { scope: string; dir: string }[] = [];
	const dirOf = (scope: string) =>
		changes.findLast((change) => scope === change.scope || scope.startsWith(`${change.scope}/`))?.dir ?? cwd;
	return programCalls(script).map((call) => {
		const result = { ...call, cwd: dirOf(call.scope) };
		const [target] = call.args;
		if (call.program === "cd" && target && !target.startsWith("-") && literal(target)) {
			changes.push({ scope: call.scope, dir: resolve(result.cwd, target) });
		}
		return result;
	});
}

export type Violation = { rule: Rule; detail?: string };

export function violation(event: ToolCallEvent, cwd: string): Violation | undefined {
	if (event.toolName === "bash" && typeof event.input.command === "string") {
		const calls = callsWithCwd(event.input.command, cwd);
		for (const rule of RULES) {
			for (const call of calls) {
				const verdict = rule.call?.(call);
				if (verdict) return { rule, detail: typeof verdict === "string" ? verdict : undefined };
			}
		}
		return undefined;
	}
	const rule = RULES.find((candidate) => candidate.tool?.(event));
	return rule && { rule };
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", (event, ctx) => {
		const broken = violation(event, ctx.cwd);
		if (broken) return { block: true, reason: `BLOCKED (${broken.rule.id}): ${broken.detail ? `${broken.detail} ` : ""}${broken.rule.rule}` };
	});
}
