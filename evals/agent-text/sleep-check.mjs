import { readFileSync } from "node:fs";
import { programCalls } from "../../home/.pi/agent/extensions/shell/commands.ts";

const commands = JSON.parse(readFileSync(0, "utf8"));
const fixed = commands.filter((command) => programCalls(command).some(({ program, inLoop }) => program === "sleep" && !inLoop));
process.stdout.write(JSON.stringify(fixed));
