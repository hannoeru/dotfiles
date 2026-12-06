import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type { ExtensionAPI, ToolCallEvent } from "@earendil-works/pi-coding-agent";
import { parseSimpleCommands, programCalls, type ProgramCall } from "./shell/commands.ts";
import { GIT_VALUE_OPTIONS } from "./shell/git.ts";

export type Call = ProgramCall & { cwd: string };

export type Rule = {
	id: string;
	rule: string;
	call?: (call: Call) => boolean;
	script?: (script: string) => boolean;
	tool?: (event: ToolCallEvent) => boolean;
};

const GITHUB_HOST = /(?:^|[/@.\s])(?:[\w-]+\.)*github(?:usercontent)?\.com(?:[/:]|$)/i;
const HTTP_CLIENTS = new Set(["curl", "wget", "http", "https", "xh"]);
const CONVENTIONAL_SUBJECT = /^[a-z]+(?:\([^()\s][^()]*\))?!?: \S/;
const SECRET_FILE = /^\.env(?:\..+)?$/;
const SECRET_EXAMPLE = /\.(?:example|sample|template|defaults?)$/;
const FILE_VIEWERS = new Set(["cat", "less", "more", "head", "tail", "bat", "nl", "strings", "xxd", "od", "source", "."]);
const NPM_INSTALLS = new Set(["install", "i", "in", "ins", "inst", "insta", "instal", "isnt", "add", "ci", "update", "up", "uninstall", "remove", "rm", "un"]);
const YARN_INSTALLS = new Set(["install", "add", "remove", "upgrade", "up"]);
const LOOP_WORDS = new Set(["while", "until", "for", "do"]);

const words = (args: string[]) => args.filter((arg) => !arg.startsWith("-"));
const unevaluated = (text: string) => text.includes("$(") || text.includes("`") || text.startsWith("$");

function subcommand(args: string[]) {
	let i = 0;
	while (i < args.length && args[i].startsWith("-")) i += GIT_VALUE_OPTIONS.has(args[i]) ? 2 : 1;
	return { name: args[i], rest: args.slice(i + 1) };
}

function projectRoot(cwd: string) {
	for (let dir = cwd; ; dir = dirname(dir)) {
		if (existsSync(resolve(dir, "package.json"))) return dir;
		if (dirname(dir) === dir) return undefined;
	}
}

function runsWrangler({ program, args }: ProgramCall) {
	const isWrangler = (word?: string) => /^wrangler(?:@.*)?$/.test(word ?? "");
	const [first, second] = words(args);
	if (program === "wrangler") return true;
	if (["npx", "pnpx", "bunx"].includes(program)) return isWrangler(first);
	if (["pnpm", "yarn", "npm", "bun"].includes(program)) {
		if (["exec", "dlx", "x"].includes(first)) return isWrangler(second);
		return program !== "npm" && isWrangler(first);
	}
	return false;
}

function commitSubjects({ program, args, cwd }: Call) {
	if (program === "gh") {
		const [group, action] = words(args);
		if (group !== "pr" || !["create", "edit"].includes(action)) return [];
		return args.flatMap((arg, i) =>
			arg === "--title" || arg === "-t" ? [args[i + 1] ?? ""] : arg.startsWith("--title=") ? [arg.slice(8)] : [],
		);
	}
	if (program !== "git") return [];
	const { name, rest } = subcommand(args);
	if (name !== "commit") return [];
	for (let i = 0; i < rest.length && rest[i] !== "--"; i++) {
		const arg = rest[i];
		if (arg === "--message" || /^-[a-zA-Z]*m$/.test(arg)) return [rest[i + 1] ?? ""];
		if (arg.startsWith("--message=")) return [arg.slice(10)];
		if (/^-m./.test(arg)) return [arg.slice(2)];
		if (arg === "--file" || arg === "-F") {
			const file = resolve(cwd, rest[i + 1] ?? "");
			return rest[i + 1] && rest[i + 1] !== "-" && existsSync(file) ? [readFileSync(file, "utf8")] : [];
		}
	}
	return [];
}

const isSecretPath = (path: string) => SECRET_FILE.test(basename(path)) && !SECRET_EXAMPLE.test(path);

export const RULES: Rule[] = [
	{
		id: "github-cli",
		rule: "Use the GitHub CLI for GitHub: a dedicated `gh` command, `gh api`, or `gh repo clone`. Do not use curl, wget, git clone of a GitHub URL, or a browser.",
		call: ({ program, args }) =>
			(HTTP_CLIENTS.has(program) && args.some((arg) => GITHUB_HOST.test(arg))) ||
			(program === "git" && subcommand(args).name === "clone" && subcommand(args).rest.some((arg) => GITHUB_HOST.test(arg))),
		tool: (event) =>
			event.toolName === "agent_browser" && JSON.stringify(event.input).split('"').some((arg) => GITHUB_HOST.test(arg)),
	},
	{
		id: "cloudflare-cli",
		rule: "Use the `cf` CLI for Cloudflare, not Wrangler. The `cf-cli` skill lists its commands. Project scripts that call Wrangler may still run through the package manager's `run`.",
		call: runsWrangler,
	},
	{
		id: "package-manager",
		rule: "Use pnpm. Use npm only in a project with package-lock.json, and yarn only in a project with yarn.lock.",
		call: ({ program, args, cwd }) => {
			if (args.some((arg) => arg === "-g" || arg === "--global")) return false;
			const root = projectRoot(cwd);
			const [first] = words(args);
			if (program === "npm" && NPM_INSTALLS.has(first)) {
				return !root || !["package-lock.json", "npm-shrinkwrap.json"].some((lock) => existsSync(resolve(root, lock)));
			}
			if (program === "yarn" && (first === undefined || YARN_INSTALLS.has(first))) {
				return !root || !existsSync(resolve(root, "yarn.lock"));
			}
			return false;
		},
	},
	{
		id: "conventional-commits",
		rule: "Commit messages and PR titles follow Conventional Commits: `type(scope): subject`, with a lowercase type, such as `fix(api): reject empty names`.",
		call: (call) =>
			commitSubjects(call).some((text) => !unevaluated(text) && !CONVENTIONAL_SUBJECT.test(text.trimStart())),
	},
	{
		id: "fixed-delay",
		rule: "Do not wait with a fixed `sleep`. Wait for an explicit condition: the process exits, or a loop polls a readiness check, with a timeout only as a safety limit.",
		script: (script) => {
			const commands = parseSimpleCommands(script);
			if (commands.some(([first]) => LOOP_WORDS.has(first))) return false;
			return programCalls(script).some(({ program }) => program === "sleep");
		},
	},
	{
		id: "secrets",
		rule: "Do not read, print, or stage secret files such as `.env`. Read `.env.example`, or ask which variable names exist.",
		call: ({ program, args }) =>
			(FILE_VIEWERS.has(program) && words(args).some(isSecretPath)) ||
			(program === "git" && subcommand(args).name === "add" && words(subcommand(args).rest).some(isSecretPath)),
		tool: (event) => event.toolName === "read" && typeof event.input.path === "string" && isSecretPath(event.input.path),
	},
	{
		id: "herdr-env",
		rule: "Run Herdr commands only inside Herdr (`HERDR_ENV=1`). Outside it, say that Herdr is not available.",
		call: ({ program }) => program === "herdr" && process.env.HERDR_ENV !== "1",
	},
];

export function callsWithCwd(script: string, cwd: string): Call[] {
	let dir = cwd;
	return programCalls(script).map((call) => {
		const result = { ...call, cwd: dir };
		if (call.program === "cd" && call.args[0] && !call.args[0].startsWith("-")) dir = resolve(dir, call.args[0]);
		return result;
	});
}

export function violation(event: ToolCallEvent, cwd: string): Rule | undefined {
	if (event.toolName === "bash" && typeof event.input.command === "string") {
		const script = event.input.command;
		const calls = callsWithCwd(script, cwd);
		return RULES.find((rule) => rule.script?.(script) || calls.some((call) => rule.call?.(call)));
	}
	return RULES.find((rule) => rule.tool?.(event));
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", (event, ctx) => {
		const broken = violation(event, ctx.cwd);
		if (broken) return { block: true, reason: `BLOCKED (${broken.id}): ${broken.rule}` };
	});
}
