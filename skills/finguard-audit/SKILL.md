---
name: finguard-audit
description: Neuro-Symbolic 45/55 financial regulatory change governance skill for Jira, Confluence SOP compilation (HKMA/SEC/EU DORA), Shift-Left remediation simulation, Teamwork Graph blast radius analysis, and SHA-256 Four-Eyes release gates.
---

# FinGuard Context — Neuro-Symbolic Financial Governance Skill (v5.0)

Use this skill whenever an engineer, compliance officer, or AI coding agent (Atlassian Rovo, Claude Code, Cursor, or CI agents) evaluates a financial, payment, clearing, ICT resilience, risk-scoring, or regulatory reporting change tracked in Jira, or traces policy impact from Confluence SOPs.

## Available Rovo & Atlassian MCP Tools (6 Tools)
1. `audit-jira-change`: Runs deterministic 6-domain financial compliance checks (`AML-01`, `REG-02`, `SOD-03`, `SEC-04`, `BCP-05`, `MRM-06`) + custom institutional rules and matches live Confluence SOPs.
2. `run-hybrid-dual-audit`: Executes parallel **45% Deterministic Rule Engine + 55% Native Forge Claude LLM (`@forge/llm`)** arbitration. Automatically runs **Round-2 Cross-Examination** when engines exhibit extreme divergence (`<=5` vs `>=95` / opposite verdicts) or **Anti-Prompt-Injection Hard Veto**, locks **`ESCALATED_HUMAN_REVIEW`** when irreconcilable, and syncs the Jira workflow Release Gate (`finguard_gate`).
3. `query-regulatory-graph`: Queries Atlassian Teamwork Graph (`/graphql/twg`) context to assess organizational blast radius, reviewer workload, and cross-team exposure.
4. `simulate-remediation-impact`: **Shift-Left simulator** — previews exact score deltas (`beforeScore -> afterScore`) and fixed controls if proposed engineering evidence (e.g., OOT backtest metrics, MLRO sign-off, KMS AES-256) were appended to a Jira ticket before modifying it.
5. `compile-policy-rules`: Uses native Forge Claude (`@forge/llm`) to compile a Confluence SOP page (`pageId`) or built-in cross-jurisdictional sample (`builtin-hkma-or2`, `builtin-sec-sr117`, `builtin-eu-dora`) into executable deterministic rules and computes a live **Policy Drift** regression preview across Jira.
6. `record-compliance-decision`: Verifies SoD (`FOUR_EYES_VERIFIED` vs `SELF_APPROVAL_WAIVER_LOGGED`), appends an immutable **SHA-256 hash-chained** governance decision (`APPROVED`, `CONDITIONAL`, or `BLOCKED`) into Forge KVS ledger (or `dryRun: true` simulation), unlocks/locks the `jira:workflowValidator` Release Gate, and stamps a Jira audit comment.

## Standard Neuro-Symbolic Governance Playbooks

### Playbook A — Pull Request / Ticket Pre-Flight Check
1. **Dual-Engine Arbitration**: Invoke `run-hybrid-dual-audit` with `issueKey` (e.g., `FIN-4` or `FIN-5`). Inspect deterministic `ruleScore` (45%), semantic `llmScore` (55%), `fusedScore`, `arbitrationStatus`, and `antiInjectionVeto`.
2. **Shift-Left Remediation**: For `CONDITIONAL` or `BLOCKED` tickets, draft missing evidence and invoke `simulate-remediation-impact` (`issueKey`, `draftEvidence`) to confirm controls turn `PASS` before committing PRs or editing tickets.
3. **Teamwork Graph Blast Radius**: Invoke `query-regulatory-graph` with `issueKey` to verify reviewer identity, assigned workload, and cross-team exposure.

### Playbook B — Regulatory SOP Rollout & Drift Analysis
1. **Compile SOP to Executable Controls**: Invoke `compile-policy-rules` with a Confluence `pageId` or template ID (`builtin-hkma-or2`, `builtin-sec-sr117`, `builtin-eu-dora`).
2. **Inspect Policy Drift**: Review impacted Jira issues and score regressions before activating rules inside the FinGuard Regulatory Hub.

### Guardrails (Never Violate)
- **Never autonomously override `ESCALATED_HUMAN_REVIEW` or `BLOCKED` status**, especially when `antiInjectionVeto` is armed (`<=5` vs `>=95` divergence or prompt-injection detection).
- Only after an authorized second-line Compliance/MLRO officer confirms sign-off should `record-compliance-decision` (`decision: "APPROVED"`, explicit `rationale`) be invoked to mint the SHA-256 hash link and unlock the `jira:workflowValidator` Release Gate.

## Connecting Third-Party Agents via Atlassian MCP
Register **FinGuard Compliance MCP** (`rovo:mcp` module `finguard-mcp-server`) in your MCP client configuration and include this `SKILL.md` so external agents discover all 6 tools cleanly within Atlassian trust boundaries (`Runs on Atlassian`, zero external API keys).
