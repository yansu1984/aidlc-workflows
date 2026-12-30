# Questions on Cline SR

Use Cline SR's `ask_question` tool for a structured AI-DLC question. Supply one complete `question` string and two to five `options`. Keep every choice supplied by the engine, in its original order, and do not add a recommendation or another option.

The person may answer in their own words instead of selecting an option. Treat that answer as the answer to the question; never make them repeat it or require an exact option label. If they select an option, use the command or meaning attached to that option by the engine.

For a gate, present only the question and its choices, then end the turn. Do not run another engine command before the person answers. A question about work already in progress is not approval to change that work.

For a Plan Approval gate, keep the engine's choice labels unchanged. A reply that approves and also asks for a change is an approval followed by a separate instruction: record the approval first, then perform the requested change as the stage directs.

When a change request already says what should change, those words are the feedback. Do not ask the person to repeat them. Ask **"What should change?"** only when their reply gives no concrete change.

When a question needs more than five options, use the numbered question text supplied by the engine. Never invent a batching scheme or silently drop a choice.

## Mandatory consolidated-summary checkpoint

Put the consolidated summary on screen as unordered bullets in the question itself, or immediately above it in the same message; never leave it only in a file or tool output:

- <each answer, as a summary bullet>
- <another answer, as a summary bullet>

and a blank line, then ask the checkpoint question with both options without A/B file-letter prefixes:

1. **Looks correct**
2. **Request changes**

END THE TURN and wait for the person's reply. Do not generate artifacts before this separate human turn and its receipt.

Record the confirmed semantic answer in the questions file as `[Answer]: Looks correct`. An agent-written confirmation is a self-selected answer and is invalid: `[Answer]: A. Looks correct`, `[Answer]: 1. Looks correct`, and other self-written answers do not prove approval.

Run the checkpoint-specific `aidlc-log.ts decision` command before the checkpoint-specific `aidlc-log.ts answer` command, with every `--unit`, `--single`, and `--questions-file` argument named by the stage. Artifact work waits until the receipt command succeeds. If the person requested changes, preserve their exact words as the feedback; if they already said what should change, those words are the feedback.

`ask_question` is the presentation mechanism, not the authority for the decision. The engine's question record and lifecycle report remain authoritative.
