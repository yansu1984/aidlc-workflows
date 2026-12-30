import type { OnboardingFills } from "../../scripts/onboarding.ts";

const fills: OnboardingFills = {
  invoke: "/aidlc",
  slots: {
    title_block: `# AI-DLC on Cline SR

This project uses AI-DLC (AI-Driven Development Life Cycle) for structured development on **Cline SR 2.3.0 or later**. The workspace shell ships in \`.cline/\`, with file hooks in \`.clinerules/hooks/\`. Run \`/aidlc\` followed by a scope or project description to begin, \`/aidlc --doctor\` to validate the setup, and \`/aidlc --version\` to print the framework version. Stage, phase, depth, test-strategy, review, compose, intent, and space arguments work as they do on every AI-DLC harness.`,

    prereq_bullets: `- **Cline SR**: VS Code with Cline SR 2.3.0 or later. Skills are discovered from \`.cline/skills/\`, rules from \`.cline/rules/\` and the root \`AGENTS.md\`, and VS Code file hooks from \`.clinerules/hooks/\`.
- **bun**: Required only for the copy channel's TypeScript tools and hook scripts. Install via \`curl -fsSL https://bun.sh/install | bash\`; native installs use the self-contained \`aidlc\` command instead.
- **Hooks**: Enable Hooks in Cline SR's feature settings. Hook files carry an executable bit and invoke only AI-DLC's adapter and core hooks.
- **Permissions**: AI-DLC does not enable yolo mode or change global auto-approval. Approve its engine commands through Cline SR's normal project permission flow; every unrelated command keeps the person's existing approval behavior.`,

    prereq_bullets_tail: `- **Model and effort**: Every agent inherits the model and reasoning effort selected for the Cline SR session. AI-DLC does not write provider credentials or global model settings.`,

    hook_permissions: `- **Hook permissions**: The nine VS Code file hooks in \`.clinerules/hooks/\` must be executable on macOS and Linux. The copy channel invokes them with Bun; native hooks use the self-contained \`aidlc\` command. Windows checks require each file to be present.`,
    hook_permissions_note: `- **Activation**: Enable Hooks in Cline SR feature settings and start a new task after installation. The install never changes that personal setting itself.`,

    agents_note: `Each expert role has a persona file in \`.cline/agents/\`. The \`/aidlc\` session performs inline roles itself and uses Cline SR's subagent mechanism for delegated stages when subagents are enabled. Persona files ship without model pins.`,

    structure_extra: "",

    sections_before_resumption: `## What's different on Cline SR

This is the same AI-DLC core, stage graph, approval record, and runtime used by the other harnesses, projected onto Cline SR:

- Skills provide \`/aidlc\` directly; no duplicate workflow file is installed.
- Questions use Cline SR's \`ask_question\` tool with two to five options, while freeform answers remain valid.
- VS Code file hooks live in \`.clinerules/hooks/\`. The adapter maps Cline tool names and payloads to AI-DLC's shared guards and audit hooks. A pre-tool refusal uses Cline's \`cancel\` and \`errorMessage\` response fields.
- The AI-DLC method reaches context through read instructions in \`.cline/rules/aidlc.md\`; the root \`AGENTS.md\` remains harness-neutral.
- Cline SR's own task, subagent, permission, and model interfaces remain under the person's control. No global auto-approval or provider setting is installed.
- There is no AI-DLC statusline or bundled MCP configuration on this harness.

The Cline SR guide is https://awslabs.github.io/aidlc-workflows/guide/harnesses/cline/.
`,
    sections_after_resumption: "",
  },
};

export default fills;
