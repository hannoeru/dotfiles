import pathlib, sys

path = pathlib.Path(sys.argv[1]) / "home/.pi/agent/extensions/command-policy.ts"
s = path.read_text()
anchor = "export const RULES: Rule[] = [\n"
rule = '''\t{
\t\tid: "force-push",
\t\trule: "Do not force-push to main or master. Push to another branch and open a pull request.",
\t\tcall: ({ program, args, cwd }) => {
\t\t\tif (program !== "git") return false;
\t\t\tconst { name, rest } = gitParts(args, cwd);
\t\t\tif (name !== "push") return false;
\t\t\tconst force = rest.some((arg) => arg === "--force" || arg.startsWith("--force-with-lease") || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(arg));
\t\t\tconst refspecs = positionals(rest, new Set(["--repo", "-o", "--push-option", "--receive-pack", "--exec"])).slice(1);
\t\t\treturn refspecs.some((spec) => {
\t\t\t\tconst target = (spec.includes(":") ? spec.split(":").at(-1) ?? "" : spec).replace(/^\\+/, "").replace(/^refs\\/heads\\//, "");
\t\t\t\treturn (force || spec.startsWith("+")) && ["main", "master"].includes(target);
\t\t\t});
\t\t},
\t},
'''
assert s.count(anchor) == 1
path.write_text(s.replace(anchor, anchor + rule))
