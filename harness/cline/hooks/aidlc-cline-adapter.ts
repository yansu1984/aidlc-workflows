#!/usr/bin/env bun
import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bunLaunchFlags } from "../tools/aidlc-runtime-paths.ts";

const HOOKS_DIR = dirname(fileURLToPath(import.meta.url));
type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function object(value: unknown): JsonObject {
  return isObject(value) ? value : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function parsedObject(value: unknown): JsonObject {
  if (typeof value !== "string") return object(value);
  try {
    return object(JSON.parse(value));
  } catch {
    return {};
  }
}

function section(raw: JsonObject, eventName: string): JsonObject {
  const camel = eventName.charAt(0).toLowerCase() + eventName.slice(1);
  const snake = eventName.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  return object(raw[camel] ?? raw[snake]);
}

function parameterSource(raw: JsonObject, event: JsonObject): unknown {
  const toolCall = object(raw.tool_call);
  return event.parameters ?? event.input ?? raw.tool_input ?? toolCall.input ?? raw.parameters;
}

function responseSource(raw: JsonObject, event: JsonObject): unknown {
  const toolCall = object(raw.tool_call);
  return event.result ?? event.response ?? event.toolResult ?? event.tool_response ??
    raw.tool_response ?? raw.tool_result ?? toolCall.result ?? toolCall.output;
}

function pickerResponse(input: JsonObject, response: unknown): unknown {
  if (response === undefined) return undefined;
  let value = response;
  if (typeof value === "string" && /^[\[{]/.test(value.trimStart())) {
    try { value = JSON.parse(value); } catch { /* The plain string is the selected label. */ }
  }
  if (isObject(value) && isObject(value.answers)) return value;
  let answer = value;
  if (isObject(value)) {
    for (const key of ["answer", "selected", "selection", "value", "label", "text", "option", "response"]) {
      if (value[key] !== undefined) {
        answer = value[key];
        break;
      }
    }
  }
  const nested = Array.isArray(input.questions) && input.questions.length === 1
    ? object(input.questions[0])
    : {};
  const question = text(input.question ?? nested.question);
  if (!question || answer === undefined || answer === null || answer === "") return { answers: {} };
  return { answers: { [question]: answer } };
}

function parameters(raw: JsonObject, event: JsonObject): JsonObject {
  const parsed = parsedObject(parameterSource(raw, event));
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "string" || !/^[\[{]/.test(value.trimStart())) continue;
    try {
      parsed[key] = JSON.parse(value);
    } catch {
      // A string that only looks structured remains an ordinary tool argument.
    }
  }
  return parsed;
}

function normalizedToolName(name: string): string {
  if (["run_commands", "execute_command", "Shell", "shell"].includes(name)) return "Bash";
  if (["read_files", "read_file", "Read"].includes(name)) return "Read";
  if (["write_to_file", "Write"].includes(name)) return "Write";
  if (["editor", "apply_patch", "replace_in_file", "Edit"].includes(name)) return "Edit";
  if (["delete_file", "Delete"].includes(name)) return "Delete";
  if (["spawn_agent", "use_subagents", "Task"].includes(name)) return "Task";
  if (["ask_question", "ask_followup_question", "AskUserQuestion"].includes(name)) return "AskUserQuestion";
  if (["search_codebase", "search_files", "Grep"].includes(name)) return "Grep";
  return name;
}

function filePaths(input: JsonObject): string[] {
  const paths = new Set<string>();
  for (const key of ["file_path", "path", "target_file", "filename", "absolute_path"]) {
    const value = text(input[key]);
    if (value) paths.add(value);
  }
  if (Array.isArray(input.files)) {
    for (const entry of input.files) {
      if (typeof entry === "string") paths.add(entry);
      else {
        const file = object(entry);
        const value = text(file.path ?? file.file_path ?? file.filename);
        if (value) paths.add(value);
      }
    }
  }
  for (const key of ["input", "patch"]) {
    const patch = text(input[key]);
    if (!patch) continue;
    for (const match of patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$/gm)) {
      paths.add(match[1].trim());
    }
    for (const match of patch.matchAll(/^\*\*\* Move to:\s*(.+)$/gm)) paths.add(match[1].trim());
  }
  return [...paths];
}

export function normalizeClineHookInput(
  rawInput: JsonObject,
  eventName: string,
  pathOverride?: string,
): JsonObject {
  const event = section(rawInput, eventName);
  const toolCall = object(rawInput.tool_call);
  const rawToolName = text(event.toolName ?? event.tool_name ?? rawInput.tool_name ?? toolCall.name) ?? "";
  const input = parameters(rawInput, event);
  const paths = filePaths(input);
  const commands = Array.isArray(input.commands) ? input.commands.filter((v) => typeof v === "string") : [];
  const sessionId = text(
    rawInput.session_id ?? rawInput.sessionId ?? rawInput.task_id ?? rawInput.taskId ??
      event.session_id ?? event.sessionId ?? event.task_id ?? event.taskId ??
      object(rawInput.sessionContext).rootSessionId,
  );
  const prompt = text(event.prompt ?? event.text ?? event.message ?? rawInput.prompt ?? rawInput.user_message);
  const rawResponse = responseSource(rawInput, event);
  const responseObject = parsedObject(rawResponse);
  const systemPrompt = text(input.systemPrompt);
  const promptedAgent = normalizedToolName(rawToolName) === "Task"
    ? systemPrompt?.match(/\baidlc-[a-z0-9-]+-agent\b/)?.[0]
    : undefined;
  const agentType = text(
    event.agentType ?? event.agent_type ?? input.subagent_type ?? input.agent_type ?? input.agent_name ??
      input.agent ?? input.name ?? promptedAgent,
  );
  const workspaceInfo = object(rawInput.workspaceInfo);
  const cwd = text(
    rawInput.cwd ?? rawInput.workspace ?? rawInput.workspaceFolder ?? rawInput.projectDir ??
      workspaceInfo.rootPath ?? (Array.isArray(rawInput.workspaceRoots) ? rawInput.workspaceRoots[0] : undefined),
  );
  const picker = normalizedToolName(rawToolName) === "AskUserQuestion";
  const subagentMessage = eventName === "PostToolUse" && normalizedToolName(rawToolName) === "Task"
    ? text(responseObject.text ?? responseObject.message ?? responseObject.outputText)
    : undefined;
  const toolResponse = picker ? pickerResponse(input, rawResponse ?? null) : rawResponse;
  const toolInput: JsonObject = {
    ...input,
    ...(commands.length > 0 ? { command: commands.join("\n") } : {}),
    ...(pathOverride ? { file_path: pathOverride } : paths.length > 0 ? { file_path: paths[0] } : {}),
    ...(paths.length > 1 ? { file_paths: paths } : {}),
    ...(agentType ? { subagent_type: agentType } : {}),
  };
  return {
    ...rawInput,
    hook_event_name: eventName,
    ...(sessionId ? { session_id: sessionId } : {}),
    ...(cwd ? { cwd } : {}),
    ...(prompt ? { prompt } : {}),
    ...(agentType ? { agent_type: agentType } : {}),
    ...(eventName === "PostToolUse" && normalizedToolName(rawToolName) === "Task"
      ? { agent_id: text(responseObject.agent_id ?? responseObject.agentId) ?? "" }
      : {}),
    ...(subagentMessage ? { last_assistant_message: subagentMessage } : {}),
    tool_name: normalizedToolName(rawToolName),
    tool_input: toolInput,
    ...(toolResponse !== undefined ? { tool_response: toolResponse } : {}),
    ...(picker && rawResponse !== undefined ? { picker_reply: rawResponse } : {}),
  };
}

function toolSucceeded(raw: JsonObject): boolean {
  const event = section(raw, "PostToolUse");
  const eventResult = parsedObject(event.result);
  const result = object(object(raw.tool_result).output);
  return event.success !== false && eventResult.success !== false && result.success !== false && raw.success !== false;
}

function guardPayloads(raw: JsonObject): JsonObject[] {
  const normalized = normalizeClineHookInput(raw, "PreToolUse");
  const paths = filePaths(object(normalized.tool_input));
  if (paths.length <= 1) return [normalized];
  return paths.map((path) => normalizeClineHookInput(raw, "PreToolUse", path));
}

function contextFrom(stdout: string): string | undefined {
  for (const line of stdout.trim().split(/\r?\n/).reverse()) {
    try {
      const value = JSON.parse(line) as JsonObject;
      const specific = object(value.hookSpecificOutput);
      return text(
        specific.additionalContext ?? value.additionalContext ?? value.contextModification ?? value.context,
      );
    } catch {
      // Try the next output line.
    }
  }
  return undefined;
}

function cancel(reason: string): void {
  process.stdout.write(`${JSON.stringify({ cancel: true, errorMessage: reason })}\n`);
}

export async function run(target: string, input: string, _extraArgs: string[] = []): Promise<number> {
  let raw: JsonObject;
  try {
    const parsed: unknown = JSON.parse(input || "{}");
    if (!isObject(parsed)) throw new Error("Cline hook input must be an object");
    raw = parsed;
  } catch {
    if (target === "guards") {
      cancel("AI-DLC could not read Cline SR's hook input, so the tool call was stopped. Retry it once; if it is stopped again, run `aidlc doctor` in the project.");
    }
    return 0;
  }

  const workspaceInfo = object(raw.workspaceInfo);
  const hookProjectDir = text(
    raw.cwd ?? workspaceInfo.rootPath ??
      (Array.isArray(raw.workspaceRoots) ? raw.workspaceRoots[0] : undefined),
  );
  const projectDirRaw = process.env.AIDLC_PROJECT_DIR ?? process.env.CLINE_PROJECT_DIR ??
    process.env.CLAUDE_PROJECT_DIR ?? hookProjectDir ?? process.cwd();
  const projectDir = isAbsolute(projectDirRaw) ? projectDirRaw : resolve(process.cwd(), projectDirRaw);
  const projectEnv = {
    ...process.env,
    AIDLC_PROJECT_DIR: projectDir,
    CLINE_PROJECT_DIR: projectDir,
    CLAUDE_PROJECT_DIR: projectDir,
    AIDLC_HARNESS_DIR: ".cline",
    AIDLC_HARNESS_NAME: "cline",
  };

  function runCore(hookFile: string, stdinText: string): { stdout: string; stderr: string; code: number } {
    const executable = process.env.AIDLC_COMPILED_EXECUTABLE;
    const hook = hookFile.replace(/^aidlc-|\.ts$/g, "");
    const authorityToken = hook === "record-human-turn" ? randomUUID() : "";
    const command = executable
      ? authorityToken
        ? [executable, "--internal-aidlc-record-human-turn", join(HOOKS_DIR, hookFile)]
        : [executable, "engine", "hook", hook]
      : authorityToken
        ? [
            process.execPath,
            ...bunLaunchFlags(),
            join(HOOKS_DIR, "..", "tools", "aidlc.ts"),
            "--internal-aidlc-record-human-turn",
            join(HOOKS_DIR, hookFile),
          ]
        : [process.execPath, ...bunLaunchFlags(), join(HOOKS_DIR, hookFile)];
    const result = Bun.spawnSync(command, {
      stdin: Buffer.from(stdinText, "utf8"),
      stdout: "pipe",
      stderr: "pipe",
      cwd: projectDir,
      env: authorityToken
        ? { ...projectEnv, AIDLC_INTERNAL_HUMAN_TURN_TOKEN: authorityToken }
        : projectEnv,
    });
    return {
      stdout: result.stdout?.toString() ?? "",
      stderr: result.stderr?.toString() ?? "",
      code: result.exitCode ?? 1,
    };
  }

  function blockedByGuard(hookFile: string, payload: JsonObject): boolean {
    const result = runCore(hookFile, JSON.stringify(payload));
    if (result.code === 0) return false;
    cancel(
      result.stderr.trim() || result.stdout.trim() ||
        `AI-DLC's ${hookFile} could not verify this tool call, so the call was stopped.`,
    );
    return true;
  }

  function forwardContext(result: { stdout: string }): void {
    const context = contextFrom(result.stdout);
    if (context) process.stdout.write(`${JSON.stringify({ contextModification: context })}\n`);
  }

  const normalized = normalizeClineHookInput(raw, "PreToolUse");
  const toolName = text(normalized.tool_name) ?? "";
  const sessionId = text(normalized.session_id);
  const prompt = text(normalizeClineHookInput(raw, "UserPromptSubmit").prompt) ?? "";

  switch (target) {
    case "session-start":
    case "session-resume": {
      const payload = {
        ...normalizeClineHookInput(raw, "SessionStart"),
        source: target === "session-resume" ? "resume" : "startup",
      };
      forwardContext(runCore("aidlc-session-start.ts", JSON.stringify(payload)));
      return 0;
    }

    case "session-end":
    case "session-error": {
      const payload = {
        ...normalizeClineHookInput(raw, "SessionEnd"),
        source: target === "session-error" ? "error" : "cancel",
      };
      runCore("aidlc-session-end.ts", JSON.stringify(payload));
      return 0;
    }

    case "mint": {
      if (sessionId) {
        runCore("aidlc-session-start.ts", JSON.stringify({
          hook_event_name: "SessionStart",
          source: "resume",
          session_id: sessionId,
          rebind_check: true,
        }));
      }
      const turn = runCore("aidlc-record-human-turn.ts", JSON.stringify({
        hook_event_name: "UserPromptSubmit",
        ...(sessionId ? { session_id: sessionId } : {}),
        prompt,
      }));
      forwardContext(turn);
      return 0;
    }

    case "guards": {
      const parameterInput = parameterSource(raw, section(raw, "PreToolUse"));
      let validParameters = isObject(parameterInput);
      if (typeof parameterInput === "string") {
        try {
          validParameters = isObject(JSON.parse(parameterInput));
        } catch {
          validParameters = false;
        }
      }
      if (!toolName || !validParameters) {
        cancel("AI-DLC could not read Cline SR's tool name or parameters, so the tool call was stopped. Retry it once; if it is stopped again, run `aidlc doctor` in the project.");
        return 0;
      }
      const guards = [
        "aidlc-state-transition-guard.ts",
        "aidlc-reviewer-scope.ts",
        "aidlc-review-freeze.ts",
      ];
      if (["Bash", "Write", "Edit", "MultiEdit", "Delete", "Task"].includes(toolName)) {
        guards.push("aidlc-plan-approval-guard.ts");
      }
      for (const payload of guardPayloads(raw)) {
        if (toolName === "Delete") payload.tool_name = "Write";
        for (const guard of guards) {
          if (blockedByGuard(guard, payload)) return 0;
        }
      }
      return 0;
    }
    case "audit-and-sensors": {
      if (!toolSucceeded(raw)) return 0;
      const payload = normalizeClineHookInput(raw, "PostToolUse");
      if (toolName === "AskUserQuestion") {
        forwardContext(runCore("aidlc-record-human-turn.ts", JSON.stringify(payload)));
      } else if (["Write", "Edit", "MultiEdit", "Delete"].includes(toolName)) {
        runCore("aidlc-write-audit-log.ts", JSON.stringify(payload));
        runCore("aidlc-run-sensors.ts", JSON.stringify(payload));
      } else if (toolName === "Bash") {
        runCore("aidlc-rebuild-stage-graph.ts", JSON.stringify(payload));
      } else if (toolName === "Task") {
        runCore("aidlc-log-subagent.ts", JSON.stringify({
          ...payload,
          hook_event_name: "SubagentStop",
        }));
      }
      return 0;
    }

    case "validate-state": {
      const payload = normalizeClineHookInput(raw, "PreCompact");
      runCore("aidlc-validate-state.ts", JSON.stringify(payload));
      return 0;
    }

    case "stop": {
      const payload = normalizeClineHookInput(raw, "Stop");
      const result = runCore("aidlc-continue-workflow.ts", JSON.stringify(payload));
      try {
        const decision = JSON.parse(result.stdout) as { decision?: string; reason?: string };
        if (decision.decision === "block" && decision.reason) {
          cancel(decision.reason);
          return 0;
        }
      } catch {
        // No pending continuation: allow Cline SR to finish the turn.
      }
      runCore("aidlc-session-end.ts", JSON.stringify({
        ...normalizeClineHookInput(raw, "SessionEnd"),
        source: "complete",
      }));
      return 0;
    }

    default:
      return 0;
  }
}

if (import.meta.main) {
  process.exit(await run(process.argv[2] ?? "", await Bun.stdin.text(), process.argv.slice(3)));
}
