# AI-DLC on Cline SR

The `cline` harness targets **Cline SR 2.3.0 or later in VS Code**. Compatibility with upstream Cline is not guaranteed. The engine, workflow state, approval records, and stage graph are shared with the other harnesses; Cline SR supplies the rules, skills, subagents, and lifecycle hooks.

## Layout

- **`.cline/`** — the AI-DLC engine tree and Cline SR's native `rules/`, `skills/`, and `agents/` surfaces. `/aidlc` comes from `.cline/skills/aidlc/SKILL.md`; no duplicate workflow is installed.
- **`.clinerules/hooks/`** — VS Code file hooks. Each file is named after its event, has no extension, and must be executable. The nine events are `TaskStart`, `TaskResume`, `TaskCancel`, `TaskError`, `TaskComplete`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, and `PreCompact`; Claude-style names such as `SessionStart`, `SessionEnd`, and `Stop` are not Cline file-hook names.
- **`AGENTS.md`** — the harness-neutral project instructions shared with other installed harnesses.
- **`aidlc/`** — workflow state and the active space's method memory.

## Prerequisites

- Cline SR 2.3.0 or later in VS Code.
- **Enable Hooks** in Cline SR's feature settings. AI-DLC does not change this personal setting.
- Native installs need only `aidlc`. Bun is required for source development and the manual-copy channel.
- Model and reasoning effort come from the Cline SR session. AI-DLC writes no provider credentials or global model settings.

Cline SR's public configuration references describe the project locations used by this port:

- [Configuration Directory Layout](https://docs.cline.bot/getting-started/config)
- [Skills](https://docs.cline.bot/customization/skills)
- [VS Code file-hook location and blocking response](https://docs.cline.bot/customization/hooks)

## Install

Install the native command as described in [Install and Lifecycle](../18-install-and-lifecycle.md), then run:

```bash
cd your-project
aidlc config --harness cline
aidlc doctor
```

Enable Hooks and start a new Cline SR task after installation. Invoke `/aidlc --doctor` first, then `/aidlc` with a project description.

`aidlc doctor` checks the Skill, rules, adapter, and every file hook's presence and executable bit. It does not require a Cline CLI and does not look for Claude Code's `settings.json`.

## Hook behavior

`harness/cline/hooks/aidlc-cline-adapter.ts` is the only Cline-specific payload boundary. It maps Cline SR tool names to the shared core hooks:

- `run_commands` and `execute_command` become `Bash`.
- `read_files` becomes `Read`; multi-file reads are checked path by path.
- `editor`, `apply_patch`, and `replace_in_file` become `Edit`; `write_to_file` becomes `Write`.
- `spawn_agent` and `use_subagents` become `Task` for AI-DLC's delegation records.
- `ask_question` and `ask_followup_question` become `AskUserQuestion`; their selected answers and unanswered results use the shared approval contract.
- VS Code's `preToolUse.parameters` and the CLI-shaped `tool_call.input` are both accepted.

A failed pre-tool guard returns Cline's `{ "cancel": true, "errorMessage": "..." }` response. Unparseable pre-tool input fails closed. Successful post-tool events run audit, sensors, and stage-graph maintenance; failed calls are not recorded as successful writes or completed subagents. User prompts are recorded through the same protected human-turn route used by the other harnesses.

`TaskStart` and `TaskResume` enter the shared SessionStart contract, `TaskCancel` and `TaskError` enter SessionEnd, and `TaskComplete` runs the shared Stop check before SessionEnd. The Stop adapter converts an AI-DLC continuation request into Cline's cancellation response. Live CLI 2.4.0 validation covers startup, resumption, completion, pre-tool blocking, and `spawn_agent` child lifecycle events. That CLI does not continue a run when `TaskComplete` returns the cancellation response, and its timeout and guard-abort paths emitted `agent_error` without executing `TaskError` or `TaskCancel`. Stop continuation and error-path cleanup therefore remain host limitations there; VS Code behavior still requires a live smoke test before it can be claimed as verified. Upstream Cline's VS Code extension does not document the same Subagent support as Cline SR.

## Permissions and coexistence

AI-DLC does not enable yolo mode, alter global auto-approval, or install MCP servers. Engine commands follow Cline SR's normal approval flow.

Existing files under `.cline/` and `.clinerules/` are preserved. AI-DLC owns only its named rules, skills, agents, and hook files; `.gitignore` and `AGENTS.md` use the normal managed-block merge. Updates and uninstalls use the same ownership records as the other harnesses.

## Development verification

Regenerate both channels and run the focused checks:

```bash
bun scripts/package.ts cline
bun scripts/package.ts --check
bun tests/unit/t355-cline-adapter.test.ts
bun run typecheck
```

The source/development outputs are generated in ignored `dist/cline/` and `dist-release/cline/`; never hand-edit them.
