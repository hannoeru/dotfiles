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
	call?: (call: Call) => boolean;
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
const WRANGLER_ONLY = new Set(["tail", "secret"]);

const literal = (word: string) => !word.includes(EXPANSION);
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
	return { rest: args.slice(args.indexOf(words[start]) + 1), dir: dirOption ? resolve(cwd, dirOption) : cwd };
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
		rule: "Use the `cf` CLI for Cloudflare. Wrangler runs only in a Wrangler project (a directory or parent with wrangler.json, wrangler.jsonc, or wrangler.toml and no cloudflare.config.ts), and for `wrangler tail` and `wrangler secret`, which `cf` lacks. The `cf-cli` skill lists the `cf` commands.",
		call: (call) => {
			const use = wranglerUse(call);
			if (!use) return false;
			const [subcommand] = positionals(use.rest, new Set());
			return !WRANGLER_ONLY.has(subcommand) && !inWranglerProject(use.dir);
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

export function violation(event: ToolCallEvent, cwd: string): Rule | undefined {
	if (event.toolName === "bash" && typeof event.input.command === "string") {
		const calls = callsWithCwd(event.input.command, cwd);
		return RULES.find((rule) => calls.some((call) => rule.call?.(call)));
	}
	return RULES.find((rule) => rule.tool?.(event));
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", (event, ctx) => {
		const broken = violation(event, ctx.cwd);
		if (broken) return { block: true, reason: `BLOCKED (${broken.id}): ${broken.rule}` };
	});
}
