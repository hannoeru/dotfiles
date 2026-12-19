import { linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

const retention = 30 * 24 * 60 * 60 * 1000;
const archive = () => join(getAgentDir(), "cowork", "full-reports");
const summary = /^(Outcome: .+\r?\nBlockers: .+\r?\nEvidence: .+)\r?\n\r?\nDetails: /;

export function reportText(path: string) {
	const report = readFileSync(path, "utf8");
	const header = summary.exec(report)?.[1];
	if (!header) return report;

	const full = join(archive(), "report-" + basename(path));
	const preview = `${header}\nFull report: ${full}`;
	if (preview.length >= report.length || Buffer.byteLength(preview) >= Buffer.byteLength(report)) return report;

	// Link the immutable inbox file. Its second name keeps it safe until acknowledgement.
	try {
		mkdirSync(archive(), { recursive: true, mode: 0o700 });
		const existing = lstatSync(full, { throwIfNoEntry: false });
		if (!existing) linkSync(path, full);
		else {
			const pending = lstatSync(path);
			if (existing.dev !== pending.dev || existing.ino !== pending.ino) return report;
		}
		return preview;
	} catch {
		return report;
	}
}

export function clearExpiredReports() {
	const cutoff = Date.now() - retention;
	const dir = archive();
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return;
	}
	for (const name of names) {
		if (!/^report-\d+-[a-f0-9-]{36}\.txt$/i.test(name)) continue;
		const path = join(dir, name);
		try {
			const file = lstatSync(path);
			// Removing the inbox link updates ctime and starts retention.
			if (file.isFile() && file.nlink === 1 && file.ctimeMs < cutoff) unlinkSync(path);
		} catch {
			// Another Commander can expire the same archive.
		}
	}
}
