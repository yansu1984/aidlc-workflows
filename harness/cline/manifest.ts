import type { HarnessManifest } from "../../scripts/manifest-types.ts";
import emit from "./emit.ts";
import onboardingFills from "./onboarding.fills.ts";

const fileHooks = [
  "TaskStart",
  "TaskResume",
  "TaskCancel",
  "TaskError",
  "TaskComplete",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PreCompact",
] as const;

const manifest: HarnessManifest = {
  name: "cline",
  productName: "Cline SR",
  choiceName: "Cline SR",
  choiceNote: "VS Code extension 2.3.0+",
  questionOptions: 5,
  configNextStep: "enable Hooks in Cline SR feature settings, start a new task in this project, then run `/aidlc --doctor`",
  newChatStep: { text: "start a new Cline SR task, then type <entry>" },
  hookActivation: {
    recovery: "Enable Hooks in Cline SR feature settings, start a new task in <folder>, then type <entry>.",
    notRunYet: "This is expected before your first Cline SR task in this folder. If you already started one, enable Hooks in Cline SR feature settings, start a new task in <folder>, then run doctor again.",
    agentStep: "Cline SR is not running AI-DLC's hooks in this project. Show the person this line: \"Enable Hooks in Cline SR feature settings, then start a new task in this folder.\" Do not change the person's global settings. Then run <next> and act on what it returns.",
  },
  harnessDir: ".cline",
  orchestratorSkillPath: ".cline/skills/aidlc/SKILL.md",
  tierFlavor: "copilot",
  rootIntegrations: [
    {
      path: ".gitattributes",
      policy: "managed-block",
      marker: "gitattributes",
      shared: "union",
      legacySignatures: {
        wholeFileHashes: ["sha256:ca91269f1b3ad2b7c6ba5b615caa1b49b052aa2f049051362734b41e07a39d79"],
      },
    },
    {
      path: ".gitignore",
      policy: "managed-block",
      marker: "gitignore",
      shared: "union",
    },
    {
      path: "AGENTS.md",
      policy: "managed-block",
      marker: "agents",
      shared: "identical",
      legacySignatures: {
        wholeFileHashes: ["sha256:2aca14c7a5b75f3a4a12192b1e760f8b91b2287244f0d45aa7c4f947ed9d1e3e"],
      },
    },
    ...fileHooks.map((name) => ({
      path: `.clinerules/hooks/${name}`,
      policy: "whole-file" as const,
      executable: true,
    })),
  ],
  coreDirs: [
    { src: "tools", dst: "tools" },
    { src: "aidlc-common", dst: "aidlc-common" },
    { src: "knowledge", dst: "knowledge" },
    { src: "sensors", dst: "sensors" },
    { src: "scopes", dst: "scopes" },
    { src: "agents", dst: "agents" },
    { src: "hooks", dst: "hooks" },
    { src: "skills/aidlc-session-cost", dst: "skills/aidlc-session-cost" },
    { src: "skills/aidlc-replay", dst: "skills/aidlc-replay" },
    { src: "skills/aidlc-outcomes-pack", dst: "skills/aidlc-outcomes-pack" },
    { src: "skills/aidlc-issue-report", dst: "skills/aidlc-issue-report" },
    { src: "skills/aidlc-knowledge", dst: "skills/aidlc-knowledge" },
  ],
  harnessFiles: [
    { src: "skills/aidlc/question-rendering.md", dst: "skills/aidlc/question-rendering.md" },
    { src: "rules-aidlc.md", dst: "rules/aidlc.md" },
    { src: "hooks/aidlc-cline-adapter.ts", dst: "hooks/aidlc-cline-adapter.ts" },
    ...fileHooks.map((name) => ({
      src: `hooks/${name}.hook`,
      dst: `.clinerules/hooks/${name}`,
      projectRoot: true,
      executable: true,
    })),
    { src: "dot-gitignore", dst: ".gitignore", projectRoot: true },
  ],
  onboarding: {
    dst: "AGENTS.md",
    projectRoot: true,
    harnessDst: "rules/aidlc-onboarding.md",
    fills: onboardingFills,
  },
  rulesRename: null,
  emit,
};

export default manifest;
