import { complete } from "@earendil-works/pi-ai/compat";
import {
	type BorderedLoader,
	type ExtensionAPI,
	type ExtensionCommandContext,
	initTheme,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import { beforeEach, expect, test, vi } from "vitest";
import handoff from "../extensions/handoff.ts";

vi.mock("@earendil-works/pi-ai/compat", () => ({ complete: vi.fn() }));

const completeMock = vi.mocked(complete);

beforeEach(() => {
	initTheme("dark");
	completeMock.mockReset();
});

interface HandoffOptions {
	description: string;
	handler: (args: string, context: ExtensionCommandContext) => Promise<void>;
}

function createExtension() {
	let options: HandoffOptions | undefined;
	const pi = {
		registerCommand: (name: string, commandOptions: HandoffOptions) => {
			expect(name).toBe("handoff");
			options = commandOptions;
		},
	} as unknown as ExtensionAPI;

	handoff(pi);
	expect(options).toBeDefined();
	return options!;
}

function user(text: string) {
	return { role: "user" as const, content: text, timestamp: 0 };
}

function session(...texts: string[]) {
	const sessionManager = SessionManager.inMemory();
	for (const text of texts) sessionManager.appendMessage(user(text));
	return sessionManager;
}

function createContext({ hasUI = true, hasModel = true, sessionManager = session("hello") } = {}) {
	const notify = vi.fn();
	const context = {
		hasUI,
		model: hasModel ? {} : undefined,
		ui: { notify },
		sessionManager,
	} as unknown as ExtensionCommandContext;
	return { context, notify };
}

test("registers the handoff command", () => {
	const options = createExtension();

	expect(options.description).toBe("Transfer context to a new focused session");
});

test.each([
	{
		name: "non-interactive sessions",
		args: "continue the task",
		contextOptions: { hasUI: false },
		message: "handoff requires interactive mode",
	},
	{
		name: "sessions without a model",
		args: "continue the task",
		contextOptions: { hasModel: false },
		message: "No model selected",
	},
	{
		name: "an empty goal",
		args: "   ",
		contextOptions: {},
		message: "Usage: /handoff <goal for new thread>",
	},
	{
		name: "sessions without messages",
		args: "continue the task",
		contextOptions: { sessionManager: session() },
		message: "No conversation to hand off",
	},
	{
		name: "sessions whose only message a context edit omits",
		args: "continue the task",
		contextOptions: {
			sessionManager: (() => {
				const sessionManager = session("hello");
				sessionManager.appendContextEdit(sessionManager.getLeafId()!, null);
				return sessionManager;
			})(),
		},
		message: "No conversation to hand off",
	},
])("rejects $name", async ({ args, contextOptions, message }) => {
	const options = createExtension();
	const { context, notify } = createContext(contextOptions);

	await options.handler(args, context);

	expect(notify).toHaveBeenCalledWith(message, "error");
});

function createGenerationContext(
	onLoader: (loader: BorderedLoader) => void = () => {},
	sessionManager = session("hello"),
) {
	const notify = vi.fn();
	const editor = vi.fn(async () => undefined);
	const custom = (factory: (...args: unknown[]) => BorderedLoader) =>
		new Promise((resolve) => {
			const tui = { requestRender: () => {} };
			const theme = { fg: (_color: string, text: string) => text };
			let loader: BorderedLoader | undefined;
			loader = factory(tui, theme, {}, (result: unknown) => {
				loader?.dispose();
				resolve(result);
			});
			onLoader(loader);
		});
	const context = {
		hasUI: true,
		model: { provider: "test" },
		ui: { notify, editor, custom },
		modelRegistry: { getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "key" }) },
		sessionManager,
	} as unknown as ExtensionCommandContext;
	return { context, notify, editor };
}

function response(stopReason: string, text: string, errorMessage?: string) {
	return { stopReason, errorMessage, content: [{ type: "text", text }] } as unknown as Awaited<
		ReturnType<typeof complete>
	>;
}

test.each([
	{
		name: "a thrown generation error",
		generate: () => Promise.reject(new Error("network down")),
		message: "Handoff failed: network down",
	},
	{
		name: "an error stop reason",
		generate: async () => response("error", "", "rate limited"),
		message: "Handoff failed: rate limited",
	},
	{
		name: "an error stop reason without a message",
		generate: async () => response("error", "partial text"),
		message: "Handoff failed: The model returned an error",
	},
	{
		name: "an empty result",
		generate: async () => response("stop", " \n "),
		message: "Handoff failed: The model returned an empty prompt",
	},
])("shows an error and opens no editor for $name", async ({ generate, message }) => {
	completeMock.mockImplementation(generate);
	const { context, notify, editor } = createGenerationContext();

	await createExtension().handler("continue the task", context);

	expect(notify.mock.calls).toEqual([[message, "error"]]);
	expect(editor).not.toHaveBeenCalled();
});

test("shows Cancelled when the model reports an abort", async () => {
	completeMock.mockResolvedValue(response("aborted", ""));
	const { context, notify, editor } = createGenerationContext();

	await createExtension().handler("continue the task", context);

	expect(notify.mock.calls).toEqual([["Cancelled", "info"]]);
	expect(editor).not.toHaveBeenCalled();
});

test("shows Cancelled when the user aborts and generation then rejects", async () => {
	let rejectGeneration: (error: Error) => void = () => {};
	const generationStarted = new Promise<void>((started) => {
		completeMock.mockImplementation(
			() =>
				new Promise((_resolve, reject) => {
					rejectGeneration = reject;
					started();
				}),
		);
	});
	const { context, notify, editor } = createGenerationContext((loader) => {
		void generationStarted.then(() => {
			loader.handleInput("\x1b");
			rejectGeneration(new Error("Request was aborted"));
		});
	});

	await createExtension().handler("continue the task", context);

	expect(notify.mock.calls).toEqual([["Cancelled", "info"]]);
	expect(editor).not.toHaveBeenCalled();
});

test("opens the editor with the generated prompt", async () => {
	completeMock.mockResolvedValue(response("stop", "## Task"));
	const { context, notify, editor } = createGenerationContext();

	await createExtension().handler("continue the task", context);

	expect(editor).toHaveBeenCalledWith("Edit handoff prompt", "## Task");
	expect(notify.mock.calls).toEqual([["Cancelled", "info"]]);
});

async function handoffInput(sessionManager: SessionManager) {
	completeMock.mockResolvedValue(response("stop", "## Task"));
	const { context } = createGenerationContext(undefined, sessionManager);

	await createExtension().handler("continue the task", context);

	expect(completeMock).toHaveBeenCalledTimes(1);
	const [message] = completeMock.mock.calls[0][1].messages;
	return (message.content as { type: "text"; text: string }[])[0].text;
}

test("sends the compaction summary, kept history, and cowork reports but not compacted history", async () => {
	const sessionManager = session("stale request");
	const kept = sessionManager.appendMessage(user("kept request"));
	sessionManager.appendCompaction("compaction summary", kept, 100);
	sessionManager.appendCustomMessageEntry("rex-cowork-report", "worker report", true);
	const edited = sessionManager.appendMessage(user("omitted request"));
	sessionManager.appendContextEdit(edited, null);
	sessionManager.appendMessage(user("latest request"));

	const input = await handoffInput(sessionManager);

	expect(input).toContain("compaction summary");
	expect(input).toContain("kept request");
	expect(input).toContain("worker report");
	expect(input).toContain("latest request");
	expect(input).toContain("## User's Goal for New Thread\n\ncontinue the task");
	expect(input).not.toContain("stale request");
	expect(input).not.toContain("omitted request");
});

test("sends the current branch and its branch summary but not the abandoned branch", async () => {
	const sessionManager = session("shared request");
	const forkPoint = sessionManager.getLeafId()!;
	sessionManager.appendMessage(user("abandoned request"));
	sessionManager.branchWithSummary(forkPoint, "branch summary");
	sessionManager.appendMessage(user("current request"));

	const input = await handoffInput(sessionManager);

	expect(input).toContain("shared request");
	expect(input).toContain("branch summary");
	expect(input).toContain("current request");
	expect(input).not.toContain("abandoned request");
});
