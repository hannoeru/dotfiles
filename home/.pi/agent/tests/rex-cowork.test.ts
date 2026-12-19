import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import rexCowork from "../extensions/rex-cowork.ts";

vi.mock("node:crypto", () => ({ randomUUID: () => assignment }));
const { spawn, snapshot } = vi.hoisted(() => ({ spawn: vi.fn(), snapshot: vi.fn() }));
vi.mock("node:child_process", () => ({
	spawn,
	execFile: Object.assign(vi.fn(), { [Symbol.for("nodejs.util.promisify.custom")]: snapshot }),
}));
vi.mock("@earendil-works/pi-coding-agent", () => ({ getAgentDir: () => process.env.PI_CODING_AGENT_DIR }));

let dir: string;
const stops: (() => void)[] = [];
const block = "block:1234";
const assignment = "01234567-89ab-4def-8123-456789abcdef";
const inbox = () => readdirSync(join(dir, "cowork", "reports", assignment));
const json = (data: unknown) => ({ stdout: JSON.stringify(data) });

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-rex-"));
	vi.stubEnv("PI_CODING_AGENT_DIR", dir);
	spawn.mockReset().mockImplementation(() => Object.assign(new EventEmitter(), { stdout: new PassThrough(), kill: vi.fn() }));
	snapshot.mockReset().mockImplementation((_, args) => {
		if (args[0] === "whoami") return json({ session_id: "session:test", block_id: "block:abcd" });
		if (args[0] === "run") return json({ block_ids: [block], window_id: "window:test" });
		if (args[0] === "session") return json({ sessions: [{ session_id: "session:test" }] });
		if (args[1] === "ls") return json({ blocks: [{ block_id: block }] });
		return json({ records: [{ state: "working" }] });
	});
});

afterEach(() => {
	for (const stop of stops.splice(0)) stop();
	vi.useRealTimers();
	vi.unstubAllEnvs();
	rmSync(dir, { recursive: true });
});

function session(id = "commander", history: unknown[] = []) {
	vi.stubEnv("REX_BLOCK", id === assignment ? block : "block:abcd");
	vi.stubEnv("PI_COWORK", id === assignment ? assignment : undefined);
	const handlers = new Map<string, (event: unknown, ctx: unknown) => void>();
	const ui = { setWidget: vi.fn(), notify: vi.fn() };
	const ctx = { ui, isIdle: () => true, sessionManager: { getEntries: () => history, getSessionId: () => id } };
	const sendMessage = vi.fn((_message: object) => { ctx.isIdle = () => false; });
	let start: () => Promise<unknown>;
	const pi = {
		registerTool: (tool: { execute: (...args: unknown[]) => Promise<unknown> }) => {
			start = () => tool.execute("id", { role: "builder", task: "test", cwd: dir }, undefined, undefined, ctx);
		},
		on: (name: string, fn: (event: unknown, ctx: unknown) => void) => handlers.set(name, fn),
		appendEntry: (customType: string, data: unknown) => history.push({ type: "custom", customType, data }),
		sendMessage,
	};
	rexCowork(pi as unknown as ExtensionAPI);
	function emit(name: string, event: unknown = {}) { handlers.get(name)?.(event, ctx); }
	function finish(text: string, aborted = false) {
		emit("agent_start");
		emit("message_end", { message: { role: "assistant", content: [{ type: "text", text }] } });
		ctx.isIdle = () => true;
		emit("agent_settled", { aborted });
	}
	function acknowledge() {
		history.push({ type: "custom_message", ...sendMessage.mock.lastCall![0] });
		finish("processed");
	}
	emit("session_start");
	const close = () => emit("session_shutdown");
	stops.push(close);
	return { start: () => start(), emit, finish, close, sendMessage, history, ui, ctx, acknowledge };
}

test("one follow-up covers ready workers, survives restart and retains the complete long report", async () => {
	const owner = session();
	await owner.start();
	owner.close();
	const history = owner.history;
	const long = "Finding " + "details ".repeat(500) + "Blocked on approval";
	session(assignment).finish(long);
	const second = "12345678-1234-4321-8123-123456789abc";
	history.push({ type: "custom", customType: "rex-cowork-member", data: {
		owner: "commander", session: "session:test", role: "reviewer", block: "block:5678", assignment: second,
	} });
	const resumed = session("commander", history);
	const other = join(dir, "cowork", "reports", second);
	writeFileSync(join(other, "review.txt"), "review passed");
	await vi.waitFor(() => expect(resumed.sendMessage).toHaveBeenCalledOnce());
	const report = resumed.sendMessage.mock.lastCall![0] as { content: string; details: string[] };
	expect(report.details).toHaveLength(2);
	expect(report.content).toContain("Finding");
	expect(report.content).toContain("Blocked on approval");
	expect(report.content).toContain("review passed");
	expect(report.content).not.toContain(long);
	const full = report.content.match(/Full report: (.+)/)![1];
	history.push({ type: "custom_message", ...report });
	resumed.close();
	const next = session("commander", history);
	await vi.waitFor(() => expect([...inbox(), ...readdirSync(other)]).toHaveLength(0));
	expect(next.sendMessage).not.toHaveBeenCalled();
	expect(readFileSync(full, "utf8")).toBe(long);
});

test("overflow stays pending until the first batch is acknowledged", async () => {
	const owner = session();
	await owner.start();
	const path = join(dir, "cowork", "reports", assignment);
	for (let i = 0; i < 5; i++) writeFileSync(join(path, i + ".txt"), "result " + i);
	await vi.waitFor(() => expect(owner.sendMessage).toHaveBeenCalledOnce());
	expect(owner.sendMessage.mock.lastCall![0]).toMatchObject({ details: ["0.txt", "1.txt", "2.txt", "3.txt"] });
	expect(inbox()).toHaveLength(5);
	owner.acknowledge();
	await vi.waitFor(() => expect(inbox()).toEqual(["4.txt"]));
	expect(owner.sendMessage.mock.lastCall![0]).toMatchObject({ details: ["4.txt"] });
	owner.acknowledge();
	await vi.waitFor(() => expect(inbox()).toHaveLength(0));
});

test("the roster records launch and status without the task text and disappears on shutdown", async () => {
	const owner = session();
	await owner.start();
	const path = join(dir, "cowork", "rosters", process.pid + ".json");
	const roster = () => JSON.parse(readFileSync(path, "utf8"));
	expect(roster().workers[0]).toEqual({ block, assignment, role: "builder", session: "session:test", window: "window:test", cwd: dir, state: "attached" });
	await vi.waitFor(() => expect(roster().workers[0].state).toBe("working"));
	owner.close();
	expect(existsSync(path)).toBe(false);
});

test("a worker stops sharing answers after changing Pi sessions in the same block", () => {
	const member = session(assignment);
	member.finish("first");
	member.ctx.sessionManager.getSessionId = () => "another-session";
	member.finish("private");
	expect(inbox()).toHaveLength(1);
});

test("a busy Commander keeps reports on disk across queue resets and retires the block only after acknowledgement", async () => {
	const owner = session();
	owner.ctx.isIdle = () => false;
	await owner.start();
	await vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
	session(assignment).finish("answer");
	const event = { type: "block_closed", payload: { block_id: block } };
	spawn.mock.results[0].value.stdout.write(JSON.stringify({ payload: { event } }) + "\n");
	await new Promise(resolve => setImmediate(resolve));
	expect(owner.sendMessage).not.toHaveBeenCalled();
	owner.finish("settled");
	await vi.waitFor(() => expect(owner.sendMessage).toHaveBeenCalledTimes(1));
	expect(owner.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("answer") }), { triggerTurn: true, deliverAs: "followUp" });
	expect(inbox()).toHaveLength(1);
	owner.finish("queue cleared", true);
	await vi.waitFor(() => expect(owner.sendMessage).toHaveBeenCalledTimes(2));
	owner.acknowledge();
	await vi.waitFor(() => expect(inbox()).toHaveLength(0));
	expect(owner.history.at(-1)).toMatchObject({ data: { owner: "commander", block } });
});

test("a failed start gets one timed retry and keeps the report for the next settlement", async () => {
	vi.useFakeTimers();
	const owner = session();
	await owner.start();
	owner.sendMessage.mockImplementation(() => {});
	session(assignment).finish("pending");
	await vi.advanceTimersByTimeAsync(20000);
	expect(owner.sendMessage).toHaveBeenCalledTimes(2);
	expect(inbox()).toHaveLength(1);
	owner.finish("ready");
	await vi.advanceTimersByTimeAsync(1);
	expect(owner.sendMessage).toHaveBeenCalledTimes(3);
	owner.acknowledge();
	await vi.advanceTimersByTimeAsync(1);
	expect(inbox()).toHaveLength(0);
});

test("a missing block still delivers its offline report once across restart", async () => {
	const owner = session();
	await owner.start();
	owner.close();
	session(assignment).finish("offline");
	snapshot.mockResolvedValueOnce(json({ blocks: [] }));
	const resumed = session("commander", owner.history);
	await vi.waitFor(() => expect(resumed.sendMessage).toHaveBeenCalledTimes(1));
	resumed.acknowledge();
	await vi.waitFor(() => expect(inbox()).toHaveLength(0));
	resumed.close();
	const next = session("commander", owner.history);
	await new Promise(resolve => setImmediate(resolve));
	expect(next.sendMessage).not.toHaveBeenCalled();
	expect(spawn).toHaveBeenCalledOnce();
});

test("the launch binds the assignment to the Pi session and reconnect retires missing blocks", async () => {
	vi.useFakeTimers();
	const owner = session();
	await owner.start();
	expect(snapshot.mock.calls[1][1]).toEqual(expect.arrayContaining(["PI_COWORK=" + assignment, "--session-id", assignment]));
	await vi.advanceTimersByTimeAsync(1);
	const child = spawn.mock.results[0].value;
	function blocked(id: string) {
		const payload = { block_id: id, name: "program_status_changed", payload: { record: { state: "blocked" } } };
		child.stdout.write(JSON.stringify({ payload: { event: { type: "block_event", payload } } }) + "\n");
	}
	blocked("block:unrelated");
	expect(owner.ui.notify).not.toHaveBeenCalled();
	blocked(block);
	expect(owner.ui.notify).toHaveBeenCalledWith("builder blocked in Rex", "warning");
	child.emit("close");
	snapshot.mockResolvedValueOnce(json({ sessions: [{ session_id: "session:test" }] })).mockResolvedValueOnce(json({ blocks: [] }));
	await vi.advanceTimersByTimeAsync(510);
	expect(spawn).toHaveBeenCalledTimes(2);
	expect(spawn.mock.results[1].value.kill).toHaveBeenCalledOnce();
	expect(owner.ui.setWidget).toHaveBeenLastCalledWith("rex-cowork-member", undefined);
});
