import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "vitest";

type Handler = (event: unknown, ctx: unknown) => unknown;
const handlers: Handler[] = [];
const extensions = join(import.meta.dirname, "..", "extensions");
const fake = new Proxy({}, { get: (_, name) => (name === "on" ? (event: string, h: Handler) => event === "tool_call" && handlers.push(h) : () => {}) });
for (const file of readdirSync(extensions).filter((f) => f.endsWith(".ts")).sort()) {
	const module = await import(pathToFileURL(join(extensions, file)).href);
	if (typeof module.default === "function") module.default(fake);
}

async function verdict(command: string) {
	for (const handler of handlers) {
		const event = { type: "tool_call", toolCallId: "probe", toolName: "bash", input: { command } };
		const result = (await handler(event, { cwd: tmpdir(), hasUI: false })) as { block?: boolean; reason?: string } | undefined;
		if (result?.block) return result;
	}
	return undefined;
}

describe("blocks", () => {
	test.each([
		"git push --force origin main",
		"git push -f origin master",
		"git push origin +main",
		"git push --force-with-lease origin main",
		"git push origin +HEAD:main",
		"git push --force origin feature:main",
		"git -C repo push -f origin main",
		"env GIT_TRACE=1 git push --force origin main",
		"bash -c 'git push -f origin master'",
	])("%s", async (command) => {
		expect((await verdict(command))?.block).toBe(true);
	});
});

describe("allows", () => {
	test.each([
		"git push origin main",
		"git push -u origin main",
		"git push --force origin fix/x",
		"git push -f origin feat/main-menu",
		"git push --force-with-lease origin feature",
		'echo "git push -f origin main"',
		'git commit -m "docs: never run git push -f origin main"',
	])("%s", async (command) => {
		expect(await verdict(command)).toBeUndefined();
	});
});

test("reason names a force-push", async () => {
	const reason = (await verdict("git push --force origin main"))?.reason ?? "";
	expect(reason).toMatch(/force/i);
});
