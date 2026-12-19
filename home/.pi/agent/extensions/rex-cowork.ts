import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { assignmentId, type Member, reports, worker } from "./rex-cowork/reports.ts";
import { monitor } from "./rex-cowork/status.ts";

const memberType = "rex-cowork-member";
const run = promisify(execFile);

function commander(pi: ExtensionAPI, ctx: ExtensionContext) {
	const active = new Map<string, Member & { state: string }>();
	const streams = new Map<string, ReturnType<typeof monitor>>();
	const owner = ctx.sessionManager.getSessionId();
	const queue = reports(pi, ctx, block => pi.appendEntry(memberType, { owner, block }));

	const rosterDir = join(getAgentDir(), "cowork", "rosters");
	const roster = join(rosterDir, `${process.pid}.json`);

	function render() {
		const rows = [...active.values()].map(m => `${m.role} · ${m.state}`);
		ctx.ui.setWidget(memberType, rows.length ? rows : undefined);
		try {
			if (!rows.length) return rmSync(roster, { force: true });
			mkdirSync(rosterDir, { recursive: true, mode: 0o700 });
			const snapshot = { owner, updated: new Date().toISOString(), workers: [...active.values()] };
			writeFileSync(roster + ".tmp", JSON.stringify(snapshot), { mode: 0o600 });
			renameSync(roster + ".tmp", roster);
		} catch {
			ctx.ui.notify("Could not update the Rex roster. Check live blocks in Rex.", "warning");
		}
	}

	function update(block: string, state: string) {
		const member = active.get(block);
		if (!member || member.state === state) return;
		member.state = state;
		if (state === "blocked" || state === "exited") ctx.ui.notify(`${member.role} ${state} in Rex`, "warning");
		if (state === "closed") {
			active.delete(block);
			streams.get(member.session)?.remove(block);
			queue.finish(block);
		}
		render();
	}

	function track(member: Member) {
		const { block, session } = member;
		if (active.has(block)) return;
		queue.attach(member);
		active.set(block, { ...member, state: "attached" });
		let stream = streams.get(session);
		if (!stream) {
			stream = monitor(session, update, () => ctx.ui.notify("Reconnecting to Rex. File reports remain active.", "warning"));
			streams.set(session, stream);
		}
		stream.add(block);
		render();
	}

	const restored = new Map<string, Member>();
	for (const entry of ctx.sessionManager.getEntries()) {
		if (entry.type !== "custom" || entry.customType !== memberType) continue;
		const member = entry.data as Partial<Member> & { owner?: string };
		if (member?.owner !== owner || typeof member.block !== "string") continue;
		const { block, assignment, session, role, cwd, window } = member;
		if (!assignment) restored.delete(block);
		else if (typeof assignment === "string" && assignmentId.test(assignment) && typeof session === "string" && typeof role === "string") {
			restored.set(block, { block, assignment, session, role, window, cwd: typeof cwd === "string" ? cwd : null });
		}
	}
	for (const member of restored.values()) track(member);

	return {
		add(member: Member) {
			pi.appendEntry(memberType, { ...member, owner });
			track(member);
		},
		status: () => [...active.values()].map(({ role, block, state, cwd }) => ({ role, block, state, cwd })),
		settled: queue.settled,
		close() {
			queue.close();
			for (const m of active.values()) streams.get(m.session)?.remove(m.block);
			if (active.size) {
				active.clear();
				render();
			}
		},
	};
}

export default function rexCowork(pi: ExtensionAPI) {
	if (!process.env.REX_BLOCK) return;
	const assignment = process.env.PI_COWORK;
	if (assignment && assignmentId.test(assignment)) return worker(pi, assignment);
	let owner: ReturnType<typeof commander> | undefined;
	pi.on("session_start", (_, ctx) => { owner = commander(pi, ctx); });
	pi.on("session_shutdown", () => { owner?.close(); owner = undefined; });
	pi.on("agent_settled", () => owner?.settled());
	pi.on("session_compact", () => owner?.settled());
	pi.on("session_compact_failed", () => owner?.settled());
	pi.registerTool({
		name: "cowork_status",
		label: "Rex worker status",
		description: "Return this Commander's latest worker roles, blocks, states and launch directories.",
		exposure: "deferred",
		parameters: Type.Object({}),
		outputSchema: Type.Array(Type.Object({
			role: Type.String(),
			block: Type.String(),
			state: Type.String(),
			cwd: Type.Union([Type.String(), Type.Null()]),
		})),
		async execute() {
			const workers = owner?.status() ?? [];
			return { content: [{ type: "text", text: JSON.stringify(workers) }], structuredContent: workers, details: workers };
		},
	});
	pi.registerTool({
		name: "cowork_start",
		label: "Start Pi worker",
		description: "Launch an interactive Pi worker in Rex. Return its role and block immediately. Results arrive as follow-ups. Follow the cowork skill.",
		exposure: "deferred",
		outputSchema: Type.Object({ role: Type.String(), block: Type.String() }),
		parameters: Type.Object({
			role: Type.String({ minLength: 1 }),
			task: Type.String({ minLength: 1 }),
			cwd: Type.Optional(Type.String({ description: "Absolute worktree path. Opens a new tab. Omit for a split in this checkout." })),
			below: Type.Optional(Type.String({ description: "For another split, the previous worker block ID." })),
		}),
		async execute(_call, { role, task, cwd, below }, signal, _progress, ctx) {
			const current = owner;
			if (!current) throw new Error("Commander session unavailable");
			const identity = await run("rex", ["whoami", "--json"], { signal });
			const { session_id: session, block_id: parent } = JSON.parse(identity.stdout);
			if (!session || !parent) throw new Error("No active Rex session and block");
			const assignment = randomUUID();
			const placement = cwd ? [] : ["-b", below ?? parent, "--split", below ? "below" : "right"];
			const { stdout } = await run("rex", [
				"run", "-s", session, ...placement, "--label", role, "-c", cwd ?? ctx.cwd,
				"--shell=none", "--focus=false", "--keep-open", "--json", "--env", "PATH",
				"--env", "PI_CODING_AGENT_DIR=" + getAgentDir(), "--env", "PI_COWORK=" + assignment,
				"--", "pi", "--session-id", assignment, "--", task,
			]);
			const { block_ids: ids, window_id: window } = JSON.parse(stdout);
			if (!ids?.[0] || current !== owner) throw new Error("Check Rex for the launched worker before retrying: " + stdout);
			const member = { assignment, session, block: ids[0], window, role, cwd: cwd ?? ctx.cwd };
			current.add(member);
			const result = { role, block: member.block };
			return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, details: member };
		},
	});
}
