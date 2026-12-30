import { describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  normalizeClineHookInput,
  run,
} from "../../dist/cline/.cline/hooks/aidlc-cline-adapter.ts";
import { REPO_ROOT } from "../harness/fixtures.ts";

describe("Cline SR hook payload normalization", () => {
  test("maps VS Code run_commands and JSON-stringified parameters to Bash", () => {
    const result = normalizeClineHookInput({
      taskId: "task-1",
      preToolUse: {
        toolName: "run_commands",
        parameters: { commands: "[\"aidlc engine orchestrate next\",\"git status\"]" },
      },
    }, "PreToolUse");

    expect(result).toMatchObject({
      hook_event_name: "PreToolUse",
      session_id: "task-1",
      tool_name: "Bash",
      tool_input: { command: "aidlc engine orchestrate next\ngit status" },
    });
  });

  test("maps CLI tool_call input without requiring the extension shape", () => {
    const result = normalizeClineHookInput({
      session_id: "session-1",
      tool_call: { name: "execute_command", input: { command: "aidlc --version" } },
    }, "PreToolUse");

    expect(result.tool_name).toBe("Bash");
    expect(result.tool_input).toMatchObject({ command: "aidlc --version" });
  });

  test("maps the live Task lifecycle envelope to shared session fields", () => {
    const result = normalizeClineHookInput({
      taskId: "conversation-1",
      sessionContext: { rootSessionId: "root-session-1" },
      workspaceRoots: ["/workspace/fallback"],
      workspaceInfo: { rootPath: "/workspace/project" },
      hookName: "agent_start",
      taskStart: { taskMetadata: {} },
    }, "SessionStart");

    expect(result).toMatchObject({
      hook_event_name: "SessionStart",
      session_id: "conversation-1",
      cwd: "/workspace/project",
    });
  });

  test("maps file edits and supports one guard payload per read path", () => {
    const edit = normalizeClineHookInput({
      preToolUse: { toolName: "editor", parameters: { path: "src/app.ts" } },
    }, "PreToolUse");
    expect(edit).toMatchObject({ tool_name: "Edit", tool_input: { file_path: "src/app.ts" } });

    const read = normalizeClineHookInput({
      preToolUse: {
        toolName: "read_files",
        parameters: { files: [{ path: "a.ts" }, { path: "b.ts" }] },
      },
    }, "PreToolUse", "b.ts");
    expect(read).toMatchObject({
      tool_name: "Read",
      tool_input: { file_path: "b.ts", file_paths: ["a.ts", "b.ts"] },
    });
  });

  test("maps spawn_agent and UserPromptSubmit to the shared core contracts", () => {
    const spawn = normalizeClineHookInput({
      preToolUse: { toolName: "spawn_agent", parameters: { agent_type: "aidlc-architect-agent" } },
    }, "PreToolUse");
    expect(spawn).toMatchObject({
      tool_name: "Task",
      agent_type: "aidlc-architect-agent",
      tool_input: { subagent_type: "aidlc-architect-agent" },
    });

    const prompt = normalizeClineHookInput({
      taskId: "task-2",
      userPromptSubmit: { prompt: "Build a REST API" },
    }, "UserPromptSubmit");
    expect(prompt).toMatchObject({ session_id: "task-2", prompt: "Build a REST API" });
  });

  test("maps live spawn_agent results without mislabeling the parent as the child", () => {
    const result = normalizeClineHookInput({
      agent_id: "parent-agent",
      postToolUse: {
        toolName: "spawn_agent",
        parameters: {
          systemPrompt: "You are the installed aidlc-architect-agent. Reply without tools.",
          task: "Reply exactly SUBAGENT_OK",
        },
        result: JSON.stringify({ text: "SUBAGENT_OK", finishReason: "completed" }),
        success: true,
      },
    }, "PostToolUse");

    expect(result).toMatchObject({
      tool_name: "Task",
      agent_type: "aidlc-architect-agent",
      agent_id: "",
      last_assistant_message: "SUBAGENT_OK",
      tool_input: { subagent_type: "aidlc-architect-agent" },
    });
  });

  test("maps ask_question results to the shared picker response contract", () => {
    const answer = normalizeClineHookInput({
      taskId: "task-3",
      postToolUse: {
        toolName: "ask_question",
        parameters: { question: "Approve this plan?", options: ["Yes", "No"] },
        result: { answer: "Yes" },
      },
    }, "PostToolUse");
    expect(answer).toMatchObject({
      session_id: "task-3",
      tool_name: "AskUserQuestion",
      tool_response: { answers: { "Approve this plan?": "Yes" } },
      picker_reply: { answer: "Yes" },
    });

    const dismissed = normalizeClineHookInput({
      postToolUse: {
        toolName: "ask_question",
        parameters: { question: "Approve this plan?", options: ["Yes", "No"] },
        result: { answer: "" },
      },
    }, "PostToolUse");
    expect(dismissed.tool_response).toEqual({ answers: {} });
  });
});

test("Task lifecycle routes preserve resume, cancel, and completion semantics", async () => {
  const payloads: Array<Record<string, unknown>> = [];
  const spy = spyOn(Bun, "spawnSync").mockImplementation(((_command: unknown, options: { stdin?: Buffer }) => {
    payloads.push(JSON.parse(Buffer.from(options.stdin ?? "").toString("utf8")) as Record<string, unknown>);
    return {
      stdout: Buffer.from('{"decision":"allow"}\n'),
      stderr: Buffer.from(""),
      exitCode: 0,
    };
  }) as typeof Bun.spawnSync);
  const raw = JSON.stringify({
    taskId: "conversation-1",
    workspaceInfo: { rootPath: "/workspace/project" },
  });
  try {
    expect(await run("session-resume", raw)).toBe(0);
    expect(await run("session-end", raw)).toBe(0);
    expect(await run("session-error", raw)).toBe(0);
    expect(await run("stop", raw)).toBe(0);
  } finally {
    spy.mockRestore();
  }
  expect(payloads.map((payload) => [payload.hook_event_name, payload.source])).toEqual([
    ["SessionStart", "resume"],
    ["SessionEnd", "cancel"],
    ["SessionEnd", "error"],
    ["Stop", undefined],
    ["SessionEnd", "complete"],
  ]);
  for (const payload of payloads) {
    expect(payload).toMatchObject({ session_id: "conversation-1", cwd: "/workspace/project" });
  }
});

test("malformed pre-tool input fails closed with Cline's cancel response", async () => {
  const writes: string[] = [];
  const spy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
    writes.push(chunk);
    return true;
  }) as typeof process.stdout.write);
  try {
    for (const input of [
      "not-json",
      "[]",
      JSON.stringify({ preToolUse: { parameters: {} } }),
      JSON.stringify({ preToolUse: { toolName: "editor", parameters: "{broken" } }),
    ]) {
      expect(await run("guards", input)).toBe(0);
    }
  } finally {
    spy.mockRestore();
  }
  const responses = writes.join("").trim().split("\n").map((line) => JSON.parse(line));
  expect(responses).toHaveLength(4);
  for (const response of responses) {
    expect(response).toMatchObject({ cancel: true });
    expect(response.errorMessage).toBeString();
  }
});

test("a Cline edit is blocked by the real core guard and returned as cancel", async () => {
  const project = mkdtempSync(join(tmpdir(), "aidlc-cline-guard-"));
  const previous = process.env.AIDLC_PROJECT_DIR;
  process.env.AIDLC_PROJECT_DIR = project;
  const writes: string[] = [];
  const spy = spyOn(process.stdout, "write").mockImplementation(((chunk: string) => {
    writes.push(chunk);
    return true;
  }) as typeof process.stdout.write);
  try {
    const input = JSON.stringify({
      preToolUse: {
        toolName: "apply_patch",
        parameters: {
          input: `*** Begin Patch\n*** Add File: ${join(project, "aidlc", ".aidlc-engine", "sessions", "presence")}\n+blocked\n*** End Patch`,
        },
      },
    });
    expect(await run("guards", input)).toBe(0);
  } finally {
    spy.mockRestore();
    if (previous === undefined) delete process.env.AIDLC_PROJECT_DIR;
    else process.env.AIDLC_PROJECT_DIR = previous;
    rmSync(project, { recursive: true, force: true });
  }
  const response = JSON.parse(writes.join("")) as { cancel?: boolean; errorMessage?: string };
  expect(response.cancel).toBe(true);
  expect(response.errorMessage).toContain("runtime records and hooks");
});

test("failed Cline post-tool events do not enter audit or completion hooks", async () => {
  let calls = 0;
  const spy = spyOn(Bun, "spawnSync").mockImplementation((() => {
    calls += 1;
    return { stdout: Buffer.from(""), stderr: Buffer.from(""), exitCode: 0 };
  }) as unknown as typeof Bun.spawnSync);
  try {
    const input = JSON.stringify({
      tool_result: { output: { success: false } },
      postToolUse: {
        toolName: "apply_patch",
        parameters: { input: "*** Begin Patch\n*** Add File: src/app.ts\n+broken\n*** End Patch" },
        result: { success: false },
        success: false,
      },
    });
    expect(await run("audit-and-sensors", input)).toBe(0);
  } finally {
    spy.mockRestore();
  }
  expect(calls).toBe(0);
});

test("copy and native file hooks expose only Cline's discovered events", () => {
  const routes = {
    TaskStart: "session-start",
    TaskResume: "session-resume",
    TaskCancel: "session-end",
    TaskError: "session-error",
    TaskComplete: "stop",
    UserPromptSubmit: "mint",
    PreToolUse: "guards",
    PostToolUse: "audit-and-sensors",
    PreCompact: "validate-state",
  };
  for (const channel of ["dist", "dist-release"]) {
    for (const [event, route] of Object.entries(routes)) {
      const hook = join(REPO_ROOT, channel, "cline", ".clinerules", "hooks", event);
      if (process.platform !== "win32") expect(statSync(hook).mode & 0o111).not.toBe(0);
      const body = readFileSync(hook, "utf8");
      expect(body).toContain(` ${route} `);
      if (channel === "dist") expect(body).toContain("bun --config=.cline/tools/aidlc-bunfig.toml");
      else expect(body).toContain("exec aidlc engine adapter cline");
    }
  }
});

test("config installs executable file hooks and refresh repairs a lost executable bit", () => {
  const project = mkdtempSync(join(tmpdir(), "aidlc-cline-config-"));
  const source = join(REPO_ROOT, "dist", "cline");
  const args = [
    join(source, ".cline", "tools", "aidlc.ts"),
    "config",
    "--harness",
    "cline",
    "--from",
    source,
    "--project-dir",
    project,
    "--mcp",
    "none",
    "--yes",
  ];
  const configure = () => spawnSync(process.execPath, args, {
    cwd: project,
    env: { ...process.env, AIDLC_SKIP_HUMAN_PRESENCE_GUARD: "1" },
    encoding: "utf8",
  });
  try {
    const installed = configure();
    expect(installed.status, installed.stdout + installed.stderr).toBe(0);
    const hook = join(project, ".clinerules", "hooks", "PreToolUse");
    if (process.platform !== "win32") {
      expect(statSync(hook).mode & 0o111).not.toBe(0);
      chmodSync(hook, 0o644);
      const refreshed = configure();
      expect(refreshed.status, refreshed.stdout + refreshed.stderr).toBe(0);
      expect(statSync(hook).mode & 0o111).not.toBe(0);
    }
    const doctor = spawnSync(process.execPath, [
      join(source, ".cline", "tools", "aidlc.ts"),
      "doctor",
      "--project-dir",
      project,
    ], {
      cwd: project,
      env: { ...process.env, AIDLC_SKIP_HUMAN_PRESENCE_GUARD: "1" },
      encoding: "utf8",
    });
    expect(doctor.status, doctor.stdout + doctor.stderr).toBe(0);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
