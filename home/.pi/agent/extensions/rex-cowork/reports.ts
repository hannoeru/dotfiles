import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clearExpiredReports, reportText } from "./preview.ts";
import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

const reportType = "rex-cowork-report";
export const assignmentId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export type Member = { assignment: string; block: string; role: string; session: string; cwd: string | null; window?: string };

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

export function reports(pi: ExtensionAPI, ctx: ExtensionContext, retire: (block: string) => void) {
	const sources = new Map<string, { member: Member; dir: string; stop: () => void; closed: boolean }>();
	let scheduled: NodeJS.Immediate | undefined;
	let retry: NodeJS.Timeout | undefined;
	let lastAttempt: string | undefined;
	let lastBatch: { file: string; block: string }[] = [];

	function schedule() {
		scheduled ??= setImmediate(drain);
	}

	// A rename can trigger several notifications. Only settlement or the retry timer
	// can redeliver an outstanding batch.
	function inboxChanged() {
		if (!lastBatch.length) schedule();
	}

	// Pi persists custom messages after message_end. Only persisted entries acknowledge a report.
	function drain() {
		scheduled = undefined;
		if (!sources.size || !ctx.isIdle()) return;
		clearTimeout(retry);
		const saved = new Set<string>();
		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type !== "custom_message" || entry.customType !== reportType) continue;
			// A single persisted filename also acknowledges delivery across a Pi reload.
			const files = Array.isArray(entry.details) ? entry.details : [entry.details];
			for (const file of files) if (typeof file === "string") saved.add(file);
		}
		// Move acknowledged workers behind any that missed the previous batch.
		for (const { file, block } of lastBatch) {
			const source = sources.get(block);
			if (!source || !saved.has(file)) continue;
			sources.delete(block);
			sources.set(block, source);
		}

		const ready: { member: Member; dir: string; files: string[] }[] = [];
		for (const [block, { member, dir, closed }] of sources) {
			try {
				const files: string[] = [];
				for (const file of readdirSync(dir).sort()) {
					if (!file.endsWith(".txt")) continue;
					if (saved.has(file)) unlinkSync(join(dir, file));
					else files.push(file);
				}
				if (files.length) ready.push({ member, dir, files });
				else if (closed) {
					sources.delete(block);
					retire(block);
				}
			} catch {
				ctx.ui.notify(`Could not process ${member.role} reports. Check ${dir} and reload Pi.`, "warning");
			}
		}
		const batch: { file: string; block: string; text: string }[] = [];
		while (ready.length && batch.length < batchLimit) {
			const source = ready.shift()!;
			const { member, dir, files } = source;
			const file = files.shift()!;
			try {
				const text = reportText(join(dir, file));
				batch.push({ file, block: member.block, text: `REPORT from ${member.role}: ${member.block}\n${text}` });
				if (files.length) ready.push(source);
			} catch {
				ctx.ui.notify(`Could not read ${member.role} report. Check ${dir}.`, "warning");
			}
		}
		lastBatch = batch.map(({ file, block }) => ({ file, block }));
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
			if (!sources.size) clearExpiredReports();
			const dir = inbox(member.assignment);
			const watcher = watch(dir, inboxChanged);
			watcher.on("error", () => ctx.ui.notify(`Report watcher failed for ${member.role}. Reload Pi.`, "warning"));
			sources.set(member.block, { member, dir, closed: false, stop: () => watcher.close() });
			inboxChanged();
		},
		finish(block: string) {
			const source = sources.get(block);
			if (!source) return;
			source.stop();
			source.closed = true;
			inboxChanged();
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
