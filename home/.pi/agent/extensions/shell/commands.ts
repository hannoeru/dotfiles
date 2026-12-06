const RESERVED_WORDS = new Set(["!", "{", "}", "if", "then", "elif", "else", "fi", "while", "until", "do", "done", "esac"]);
const ASSIGNMENT = /^[A-Za-z_]\w*=/;
const WRAPPERS: Record<string, { valueOptions: string[]; operands?: number }> = {
	time: { valueOptions: [] },
	command: { valueOptions: [] },
	exec: { valueOptions: ["-a"] },
	nohup: { valueOptions: [] },
	env: { valueOptions: ["-u", "--unset", "-C", "--chdir", "-S", "--split-string"] },
	sudo: { valueOptions: ["-u", "--user", "-g", "--group", "-h", "--host", "-p", "--prompt", "-C", "-D", "-r", "-t", "-U"] },
	nice: { valueOptions: ["-n", "--adjustment"] },
	timeout: { valueOptions: ["-s", "--signal", "-k", "--kill-after"], operands: 1 },
	watch: { valueOptions: ["-n", "--interval", "-q", "--equexit"] },
	xargs: {
		valueOptions: ["-n", "--max-args", "-I", "--replace", "-L", "--max-lines", "-P", "--max-procs", "-d", "--delimiter", "-s", "-E", "-a", "--arg-file"],
	},
};
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);
const FIND_ACTIONS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);

export const EXPANSION = "\u0000";

export type SimpleCommand = { words: string[]; scope: string };

function closingParen(script: string, open: number) {
	let depth = 0;
	for (let i = open; i < script.length; i++) {
		const char = script[i];
		if (char === "\\") i++;
		else if (char === "'") i = script.indexOf("'", i + 1) === -1 ? script.length : script.indexOf("'", i + 1);
		else if (char === "(") depth++;
		else if (char === ")" && --depth === 0) return i;
	}
	return script.length;
}

function closingBacktick(script: string, open: number) {
	for (let i = open + 1; i < script.length; i++) {
		if (script[i] === "\\") i++;
		else if (script[i] === "`") return i;
	}
	return script.length;
}

export function parseSimpleCommands(script: string, scope = ""): SimpleCommand[] {
	const commands: SimpleCommand[] = [];
	const heredocs: { delimiter: string; stripTabs: boolean }[] = [];
	const nested: string[] = [];
	const scopes: string[] = [];
	let current = scope;
	let opened = 0;
	let inBacktick = false;
	let words: string[] = [];
	let word: string | undefined;
	let pendingHeredoc: { stripTabs: boolean } | undefined;
	let outputTarget = false;

	const endWord = () => {
		if (word === undefined) return;
		if (outputTarget) outputTarget = false;
		else if (pendingHeredoc) heredocs.push({ delimiter: word.replaceAll(EXPANSION, ""), ...pendingHeredoc });
		else words.push(word);
		pendingHeredoc = undefined;
		word = undefined;
	};
	const endCommand = () => {
		endWord();
		outputTarget = false;
		if (words.length > 0) commands.push({ words, scope: current });
		words = [];
		for (const inner of nested.splice(0)) commands.push(...parseSimpleCommands(inner, `${current}/${opened++}`));
	};
	const enter = () => {
		endCommand();
		scopes.push(current);
		current = `${current}/${opened++}`;
	};
	const leave = () => {
		endCommand();
		current = scopes.pop() ?? current;
	};

	for (let i = 0; i < script.length; i++) {
		const char = script[i];
		if (char === "'") {
			const end = script.indexOf("'", i + 1);
			const close = end === -1 ? script.length : end;
			word = (word ?? "") + script.slice(i + 1, close);
			i = close;
		} else if (char === '"') {
			word ??= "";
			for (i++; i < script.length && script[i] !== '"'; i++) {
				if (script[i] === "\\") {
					i++;
					word += script[i] ?? "";
				} else if (script.startsWith("$(", i)) {
					const close = closingParen(script, i + 1);
					nested.push(script.slice(i + 2, close));
					word += EXPANSION + script.slice(i, close + 1);
					i = close;
				} else if (script[i] === "`") {
					const close = closingBacktick(script, i);
					nested.push(script.slice(i + 1, close));
					word += EXPANSION + script.slice(i, close + 1);
					i = close;
				} else if (script[i] === "$") {
					word += EXPANSION + "$";
				} else {
					word += script[i];
				}
			}
		} else if (char === "\\") {
			i++;
			if (i < script.length && script[i] !== "\n") word = (word ?? "") + script[i];
		} else if (char === "$") {
			word = (word ?? "") + EXPANSION + "$";
		} else if (char === "#" && word === undefined) {
			const newline = script.indexOf("\n", i);
			i = (newline === -1 ? script.length : newline) - 1;
		} else if (char === "\n") {
			endCommand();
			for (const heredoc of heredocs.splice(0)) i = skipHeredoc(script, i + 1, heredoc);
		} else if (char === "(") {
			if (word?.endsWith(EXPANSION + "$")) word = word.slice(0, -2) || undefined;
			enter();
		} else if (char === ")") {
			leave();
		} else if (char === "`") {
			if (inBacktick) leave();
			else enter();
			inBacktick = !inBacktick;
		} else if (";&|".includes(char)) {
			endCommand();
		} else if (script.startsWith("<<<", i)) {
			endWord();
			i += 2;
		} else if (script.startsWith("<<", i)) {
			endWord();
			const stripTabs = script[i + 2] === "-";
			pendingHeredoc = { stripTabs };
			i += stripTabs ? 2 : 1;
		} else if (char === "<" || char === ">") {
			if (word !== undefined && /^\d+$/.test(word)) word = undefined;
			endWord();
			if (char === ">" && script[i + 1] === ">") i++;
			if (script[i + 1] === "&" || script[i + 1] === "|") i++;
			outputTarget = char === ">";
		} else if (char === " " || char === "\t") {
			endWord();
		} else {
			word = (word ?? "") + char;
		}
	}
	endCommand();
	return commands;
}

function skipHeredoc(
	script: string,
	bodyStart: number,
	{ delimiter, stripTabs }: { delimiter: string; stripTabs: boolean },
) {
	let lineStart = bodyStart;
	while (lineStart < script.length) {
		const newline = script.indexOf("\n", lineStart);
		const lineEnd = newline === -1 ? script.length : newline;
		const line = script.slice(lineStart, lineEnd);
		if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) return lineEnd;
		lineStart = lineEnd + 1;
	}
	return script.length;
}

export type ProgramCall = { program: string; args: string[]; inLoop: boolean; scope: string };

function callsIn(words: string[], scope: string, inLoop: boolean): ProgramCall[] {
	let i = 0;
	while (i < words.length && (RESERVED_WORDS.has(words[i]) || ASSIGNMENT.test(words[i]))) i++;
	if (i === words.length) return [];

	const program = words[i].split("/").at(-1) ?? "";
	const args = words.slice(i + 1);
	const wrapper = WRAPPERS[program];
	if (wrapper) {
		let operands = wrapper.operands ?? 0;
		let j = 0;
		for (; j < args.length; j++) {
			if (wrapper.valueOptions.includes(args[j])) j++;
			else if (args[j].startsWith("-") || ASSIGNMENT.test(args[j])) continue;
			else if (operands > 0) operands--;
			else break;
		}
		return callsIn(args.slice(j), scope, inLoop);
	}
	if (program === "eval") return programCalls(args.join(" "), inLoop, scope);
	if (program === "find") {
		return [
			{ program, args, inLoop, scope },
			...args.flatMap((arg, k) => {
				if (!FIND_ACTIONS.has(arg)) return [];
				const action = args.slice(k + 1);
				const end = action.findIndex((word) => word === ";" || word === "+");
				return callsIn(end === -1 ? action : action.slice(0, end), scope, inLoop);
			}),
		];
	}
	const flag = SHELLS.has(program) ? args.findIndex((arg) => /^-[a-z]*c$/.test(arg)) : -1;
	const script = flag === -1 ? undefined : args[flag + 1];
	return [{ program, args, inLoop, scope }, ...(script === undefined ? [] : programCalls(script, inLoop, `${scope}/${program}`))];
}

export function programCalls(script: string, inLoop = false, scope = ""): ProgramCall[] {
	let depth = 0;
	return parseSimpleCommands(script, scope).flatMap(({ words, scope }) => {
		if (words[0] === "do") depth++;
		const calls = callsIn(words, scope, inLoop || depth > 0);
		if (words[0] === "done") depth = Math.max(0, depth - 1);
		return calls;
	});
}

export function positionals(args: string[], valueOptions: Set<string>) {
	const words: string[] = [];
	for (let i = 0; i < args.length && args[i] !== "--"; i++) {
		if (valueOptions.has(args[i])) i++;
		else if (!args[i].startsWith("-")) words.push(args[i]);
	}
	return words;
}
