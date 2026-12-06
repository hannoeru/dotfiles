import { describe, expect, test } from "vitest";
import { EXPANSION, positionals, programCalls } from "../extensions/shell/commands.ts";

const programs = (script: string) => programCalls(script).map(({ program, args }) => [program, ...args].join(" "));

describe("programCalls", () => {
	test.each([
		["git status", ["git status"]],
		["/usr/bin/git status", ["git status"]],
		["FOO=1 BAR=2 git status", ["git status"]],
		["a; b && c || d | e", ["a", "b", "c", "d", "e"]],
		["if git diff --quiet; then git push; fi", ["git diff --quiet", "git push"]],
		["echo $(git rev-parse HEAD)", ["echo", "git rev-parse HEAD"]],
		["git commit -m 'a; git push'", ["git commit -m a; git push"]],
		['git commit -m "a && git push"', ["git commit -m a && git push"]],
		["echo hi # git push", ["echo hi"]],
		["cat <<EOF\ngit push\nEOF\ngit status", ["cat", "git status"]],
		["cat <<-EOF\n\tgit push\n\tEOF\ngit status", ["cat", "git status"]],
	])("splits %j into simple commands", (script, expected) => {
		expect(programs(script)).toEqual(expected);
	});

	test.each([
		["time git push", ["git push"]],
		["command git push", ["git push"]],
		["exec -a name git push", ["git push"]],
		["nohup git push", ["git push"]],
		["env -u HOME FOO=1 git push", ["git push"]],
		["sudo -u root git push", ["git push"]],
		["nice -n 5 git push", ["git push"]],
		["timeout -s KILL 30 git push", ["git push"]],
		["watch -n 5 git push", ["git push"]],
		["xargs -n 1 -I {} git push", ["git push"]],
	])("unwraps %j", (script, expected) => {
		expect(programs(script)).toEqual(expected);
	});

	test.each([
		["bash -c 'git push'", ["bash -c git push", "git push"]],
		["sh -ec 'git push'", ["sh -ec git push", "git push"]],
		["bash script.sh", ["bash script.sh"]],
		["eval 'git push'", ["git push"]],
		["find . -exec git push \\;", ["find . -exec git push ;", "git push"]],
		["find . -execdir git add {} +", ["find . -execdir git add {} +", "git add {}"]],
		["find . -name x", ["find . -name x"]],
	])("reads the commands inside %j", (script, expected) => {
		expect(programs(script)).toEqual(expected);
	});
});

describe("expansions, loops, scopes, and redirects", () => {
	test.each([
		['echo "$(git push)"', ["echo " + EXPANSION + "$(git push)", "git push"]],
		['echo "`git push`"', ["echo " + EXPANSION + "`git push`", "git push"]],
		['echo "a $(b "$(c)")"', ["echo a " + EXPANSION + '$(b "$(c)")', "b " + EXPANSION + "$(c)", "c"]],
		["echo `git push`", ["echo", "git push"]],
		["cat > out.txt <<EOF\nx\nEOF", ["cat"]],
		["git commit -m x 2>&1 -n", ["git commit -m x -n"]],
		["npx wrangler --version 2>/dev/null >out.log", ["npx wrangler --version"]],
		["echo 2 > two.txt", ["echo 2"]],
		["cat < in.txt", ["cat in.txt"]],
	])("reads %j", (script, expected) => {
		expect(programs(script)).toEqual(expected);
	});

	test("marks shell-expanded text but not single-quoted text", () => {
		const [quoted, single] = programCalls("echo \"$HOME\" '$HOME'")[0].args;
		expect(quoted).toBe(EXPANSION + "$HOME");
		expect(single).toBe("$HOME");
	});

	test("marks calls inside a loop body", () => {
		const loop = (script: string) => programCalls(script).map(({ program, inLoop }) => `${program}:${inLoop}`);
		expect(loop("until a; do b; done; c")).toEqual(["a:false", "b:true", "c:false"]);
		expect(loop("sh -c 'while a; do b; done'")).toEqual(["sh:false", "a:false", "b:true"]);
	});

	test("gives each subshell its own scope", () => {
		const scopes = programCalls("a; (b; (c)); d; $(e)").map(({ program, scope }) => `${program}${scope}`);
		expect(scopes).toEqual(["a", "b/0", "c/0/1", "d", "e/2"]);
	});
});

describe("positionals", () => {
	const valueOptions = new Set(["-C", "--repo"]);

	test.each([
		[["worktree", "add", "x"], ["worktree", "add", "x"]],
		[["-C", "dir", "worktree", "list"], ["worktree", "list"]],
		[["--repo", "o/r", "-q", "pr", "view"], ["pr", "view"]],
		[["push", "--", "-not-an-option"], ["push"]],
	])("%j → %j", (args, expected) => {
		expect(positionals(args, valueOptions)).toEqual(expected);
	});
});
