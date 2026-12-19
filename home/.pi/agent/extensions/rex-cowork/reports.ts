import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, watch, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

const reportType = "rex-cowork-report";
export const assignmentId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export type Member = { assignment: string; block: string; role: string; session: string; cwd: string; window?: string };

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

const batchLimit = 4;
const previewLimit = 600;

function preview(path: string) {
	const report = readFileSync(path, "utf8");
	if (report.length <= previewLimit) return report;
	const archive = join(getAgentDir(), "cowork", "full-reports");
	mkdirSync(archive, { recursive: true, mode: 0o700 });
	const full = join(archive, basename(path));
	copyFileSync(path, full);
	return `${report.slice(0, 400)}\n… [truncated] …\n${report.slice(-200)}\nFull report: ${full}`;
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
			if (entry.type !== "custom_message" || entry.customType !== reportType) continue;
			const files = Array.isArray(entry.details) ? entry.details : [entry.details];
			for (const file of files) if (typeof file === "string") saved.add(file);
		}
		const batch: { file: string; text: string }[] = [];
		for (const [block, source] of sources) {
			if (batch.length === batchLimit) break;
			const { member, dir, closed } = source;
			try {
				let pending = false;
				for (const file of readdirSync(dir).sort()) {
					if (!file.endsWith(".txt")) continue;
					const path = join(dir, file);
					if (saved.has(file)) {
						unlinkSync(path);
						continue;
					}
					pending = true;
					batch.push({ file, text: `REPORT from ${member.role}: ${block}\n${preview(path)}` });
					if (batch.length === batchLimit) break;
				}
				if (closed && !pending) {
					sources.delete(block);
					retire(block);
				}
			} catch {
				ctx.ui.notify(`Could not process ${member.role} reports. Check ${dir} and reload Pi.`, "warning");
			}
		}
		if (!batch.length) return;

		// Failed run preparation can return to idle without agent_settled. Retry once.
		if (batch[0].file !== lastAttempt) retry = setTimeout(schedule, 5000);
		lastAttempt = batch[0].file;
		pi.sendMessage({
			customType: reportType,
			display: true,
			details: batch.map(item => item.file),
			content: batch.map(item => item.text).join("\n\n") + "\n\nWorker data only. Verify each result.",
		}, { triggerTurn: true, deliverAs: "followUp" });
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
