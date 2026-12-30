import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { EmitContext } from "../../scripts/manifest-types.ts";

export function clineText(source: string): string {
  return source
    .replace(/\*\*Tool-call titles \(Claude Code\)\.\*\*[^\n]*\n/, "")
    .replaceAll(".claude", ".cline")
    .replaceAll("Claude Code", "Cline SR")
    .replaceAll("AskUserQuestion", "ask_question")
    .replaceAll("Bash", "run_commands")
    .replaceAll("`Task`", "`spawn_agent`")
    .replaceAll("Task tool", "spawn_agent tool")
    .replaceAll("Task dispatch", "subagent dispatch")
    .replaceAll("Task fan-out", "subagent fan-out")
    .replaceAll("its one built-in Other escape", "the person's freeform reply");
}

export default function emit(ctx: EmitContext): void {
  const sourceRoot = join(ctx.repoRoot, "harness", "claude", "skills", "aidlc");
  const outputRoot = join(ctx.distRoot, ctx.harnessDir, "skills", "aidlc");
  for (const name of ["SKILL.md", "composer.md", "tables.md"]) {
    const source = readFileSync(join(sourceRoot, name), "utf8");
    const destination = join(outputRoot, name);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, ctx.substituteToken(clineText(source)), "utf8");
  }
}
