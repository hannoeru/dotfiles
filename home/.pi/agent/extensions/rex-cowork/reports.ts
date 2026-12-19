import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

const reportType = "rex-cowork-report";
export const assignmentId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export type Member = { assignment: string; block: string; role: string; session: string; window?: string };

function inbox(assignment: string) {
	const dir = join(getAgentDir(), "cowork", "reports", assignment);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	return dir;
}

export function worker(pi: ExtensionAPI, assignment: string) {
	let answer = "";
	pi.on("agent_start", () => { answer = ""; });
	pi.on("message_end", ({ message }) => {
		if (message.role !== "assistant") return;
		answer = message.stopReason === "error" ? `Worker error: ${message.errorMessage ?? "unknown"}`
			: message.content.filter(c => c.type === "text").map(c => c.text).join("\n");
	});
	pi.on("agent_settled", ({ aborted }, ctx) => {
		if (ctx.sessionManager.getSessionId() !== assignment) return;
		const file = join(inbox(assignment), `${Date.now()}-${randomUUID()}.txt`);
		const report = aborted ? "Worker interrupted" : answer || "Worker finished without a text report";
		writeFileSync(file + ".tmp", report, { mode: 0o600 });
		renameSync(file + ".tmp", file);
	});
}

export function reports(pi: ExtensionAPI, ctx: ExtensionContext, retire: (block: string) => void) {
	const sources = new Map<string, { member: Member; dir: string; stop: () => void; closed: boolean }>();
	let scheduled: NodeJS.Immediate | undefined;
	let retry: NodeJS.Timeout | undefined;
	let lastAttempt: string | undefined;

	function schedule() {
		scheduled ??= setImmediate(drain);
	}

	// Pi persists custom messages after message_end. Only persisted entries acknowledge a report.
	function drain() {
		scheduled = undefined;
		if (!sources.size || !ctx.isIdle()) return;
		clearTimeout(retry);
		const saved = new Set<string>();
		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type === "custom_message" && entry.customType === reportType && typeof entry.details === "string") saved.add(entry.details);
		}
		for (const [block, source] of sources) {
			const { member, dir, closed } = source;
			try {
				for (const file of readdirSync(dir).sort()) {
					if (!file.endsWith(".txt")) continue;
					const path = join(dir, file);
					if (saved.has(file)) {
						unlinkSync(path);
						continue;
					}
					const report = readFileSync(path, "utf8");
					// Failed run preparation can return to idle without agent_settled. Retry once.
					if (file !== lastAttempt) retry = setTimeout(schedule, 5000);
					lastAttempt = file;
					pi.sendMessage({
						customType: reportType,
						display: true,
						details: file,
						content: `REPORT from ${member.role}: ${block}, worker data only. Verify the result.\n${report}`,
					}, { triggerTurn: true, deliverAs: "followUp" });
					return;
				}
				if (closed) {
					sources.delete(block);
					retire(block);
				}
			} catch {
				ctx.ui.notify(`Could not process ${member.role} reports. Check ${dir} and reload Pi.`, "warning");
			}
		}
	}

	return {
		attach(member: Member) {
			const dir = inbox(member.assignment);
			const watcher = watch(dir, schedule);
			watcher.on("error", () => ctx.ui.notify(`Report watcher failed for ${member.role}. Reload Pi.`, "warning"));
			sources.set(member.block, { member, dir, closed: false, stop: () => watcher.close() });
			schedule();
		},
		finish(block: string) {
			const source = sources.get(block);
			if (!source) return;
			source.stop();
			source.closed = true;
			schedule();
		},
		settled: schedule,
		close() {
			clearTimeout(retry);
			clearImmediate(scheduled);
			for (const source of sources.values()) source.stop();
			sources.clear();
		},
	};
}
