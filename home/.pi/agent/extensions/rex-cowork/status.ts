import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const run = promisify(execFile);

async function snapshot(args: string[], signal: AbortSignal) {
	const { stdout } = await run("rex", args, { timeout: 5000, signal });
	return JSON.parse(stdout);
}

// The SDK's codemode calls end with the tool call. The extension owns this longer-lived stream.
export function monitor(session: string, update: (block: string, state: string) => void, warn: () => void) {
	const blocks = new Set<string>();
	let stop: (() => void) | undefined;
	let retry: NodeJS.Timeout | undefined;
	let delay = 500;
	let inspect: ((id: string) => void) | undefined;

	function connect() {
		const controller = new AbortController();
		const { signal } = controller;
		const child = spawn("rex", ["events", "-s", session, "--json"], { stdio: ["ignore", "pipe", "ignore"] });
		const lines = createInterface({ input: child.stdout });
		stop = () => {
			inspect = undefined;
			controller.abort();
			lines.close();
			child.kill();
		};
		function reconnect() {
			if (signal.aborted) return;
			stop?.();
			if (delay === 500) warn();
			const lookup = new AbortController();
			stop = () => lookup.abort();
			retry = setTimeout(async () => {
				try {
					const view = await snapshot(["session", "ls", "--json"], lookup.signal);
					if (lookup.signal.aborted) return;
					if (!view.sessions.some((s: { session_id: string }) => s.session_id === session)) {
						for (const id of blocks) update(id, "closed");
						return;
					}
				} catch { /* A failed lookup cannot establish that a session closed. */ }
				if (!lookup.signal.aborted && blocks.size) connect();
			}, delay);
			delay = Math.min(30000, delay * 2);
		}
		child.once("error", reconnect);
		child.once("close", reconnect);

		// A live event supersedes any snapshot already in flight.
		const pending = new Set(blocks);
		lines.on("line", line => {
			let event;
			try { event = JSON.parse(line).payload?.event; } catch { return; }
			const data = event?.payload;
			const id = data?.block_id;
			if (!blocks.has(id)) return;
			let state;
			if (event.type === "block_closed") state = "closed";
			else if (data.name === "child_exited") state = "exited";
			else if (data.name === "program_status_changed") state = data.payload?.record?.state;
			if (typeof state !== "string") return;
			delay = 500;
			pending.delete(id);
			update(id, state);
		});
		async function readStatus(id: string) {
			const status = await snapshot(["block", "call", "-s", session, "-b", id, "program_status"], signal);
			const state = status.records.at(-1)?.state ?? "attached";
			if (!signal.aborted && pending.has(id) && typeof state === "string") update(id, state);
		}
		inspect = id => {
			pending.add(id);
			void readStatus(id).catch(reconnect);
		};
		async function reconcile() {
			const view = await snapshot(["block", "ls", "-s", session, "--json"], signal);
			const live = new Set(view.blocks.map((b: { block_id: string }) => b.block_id));
			for (const id of initial) {
				if (signal.aborted) return;
				if (!blocks.has(id) || !pending.has(id)) continue;
				if (!live.has(id)) {
					update(id, "closed");
					continue;
				}
				await readStatus(id);
			}
		}
		const initial = [...blocks];
		void reconcile().catch(reconnect);
	}
	return {
		add(id: string) {
			blocks.add(id);
			if (blocks.size === 1) retry = setTimeout(connect, 0);
			else inspect?.(id);
		},
		remove(id: string) {
			blocks.delete(id);
			if (!blocks.size) {
				clearTimeout(retry);
				stop?.();
				delay = 500;
			}
		},
	};
}
