import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, test } from "vitest";
import contextMd from "../extensions/context-md.ts";

let root: string;
type Options = { cwd: string; contextFiles: { path: string; content: string }[] };
let handler: (event: { systemPromptOptions: Options }) => void;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "context-md-"));
	contextMd({ on: (_: string, h: typeof handler) => (handler = h) } as unknown as ExtensionAPI);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function start(cwd: string, contextFiles: Options["contextFiles"] = []) {
	const options = { cwd, contextFiles };
	handler({ systemPromptOptions: options });
	return options.contextFiles;
}

test("loads CONTEXT.md files from the repository root down to the working directory", () => {
	mkdirSync(join(root, "repo/.git"), { recursive: true });
	mkdirSync(join(root, "repo/pkg/src"), { recursive: true });
	writeFileSync(join(root, "CONTEXT.md"), "outside the repository");
	writeFileSync(join(root, "repo/CONTEXT.md"), "Order: a confirmed purchase.");
	writeFileSync(join(root, "repo/pkg/CONTEXT.md"), "Cart: unconfirmed lines.");

	expect(start(join(root, "repo/pkg/src"))).toEqual([
		{ path: join(root, "repo/CONTEXT.md"), content: "Order: a confirmed purchase." },
		{ path: join(root, "repo/pkg/CONTEXT.md"), content: "Cart: unconfirmed lines." },
	]);
});

test("keeps the files Pi loaded and adds a CONTEXT.md only once", () => {
	mkdirSync(join(root, ".git"));
	writeFileSync(join(root, "CONTEXT.md"), "Terms.");
	const agents = { path: join(root, "AGENTS.md"), content: "Rules." };
	const files = start(root, [agents]);
	expect(files).toEqual([agents, { path: join(root, "CONTEXT.md"), content: "Terms." }]);
	handler({ systemPromptOptions: { cwd: root, contextFiles: files } });
	expect(files).toHaveLength(2);
});

test("adds nothing without CONTEXT.md", () => {
	mkdirSync(join(root, ".git"));
	expect(start(root)).toEqual([]);
});
