---
name: finguard-audit
description: Neuro-Symbolic 45/55 financial regulatory change governance skill for Jira, Confluence SOP compilation, Teamwork Graph blast radius analysis, and SHA-256 Four-Eyes release gates.
---

# FinGuard Context — Neuro-Symbolic Financial Governance Skill (v4.1)

Use this skill whenever an engineer, compliance officer, or AI coding agent evaluates a financial, payment, clearing, risk-scoring, or regulatory reporting change tracked in Jira, or traces policy impact from Confluence SOPs.

## Available Rovo & Atlassian MCP Tools
- `audit-jira-change`: Runs deterministic 6-domain financial compliance checks (`AML-01`, `REG-02`, `SOD-03`, `SEC-04`, `BCP-05`, `MRM-06`) + custom institutional rules and matches live Confluence SOPs.
- `run-hybrid-dual-audit`: Executes parallel **45% Deterministic Rule Engine + 55% Native Forge Claude LLM (`@forge/llm`)** arbitration. Automatically runs **Round-2 Cross-Examination** when engines exhibit extreme divergence (`<=5` vs `>=95` / opposite verdicts) or **Anti-Prompt-Injection Hard Veto**, locks **`ESCALATED_HUMAN_REVIEW`** when irreconcilable, and syncs the Jira workflow Release Gate (`finguard_gate`).
- `query-regulatory-graph`: Queries Atlassian Teamwork Graph (`/graphql/twg`) context to assess organizational blast radius, reviewer workload, and cross-team exposure.
- `record-compliance-decision`: Appends an immutable, **SHA-256 hash-chained** governance decision (`APPROVED`, `CONDITIONAL`, or `BLOCKED`) into Forge KVS ledger, unlocks/locks the `jira:workflowValidator` Release Gate, and stamps a Jira audit comment.

## Standard Neuro-Symbolic Audit Procedure
1. **Run Hybrid Dual-Engine Audit**: Invoke `run-hybrid-dual-audit` with the Jira `issueKey` (e.g., `FIN-4` or `FIN-5`). Inspect both deterministic `ruleScore` (45%) and semantic `llmScore` (55%), weighted `fusedScore`, `arbitrationStatus` (`CONSENSUS`, `RESOLVED_ROUND_2`, or `ESCALATED_HUMAN_REVIEW`), and `releaseGate.gateStatus`.
2. **Verify Deterministic Baseline & Controls**: Review failing or warning control domains (`AML-01`..`MRM-06`) and actionable `remediationChecklist` items; use `audit-jira-change` when a fast zero-LLM deterministic snapshot is sufficient.
3. **Assess Teamwork Graph Blast Radius**: Invoke `query-regulatory-graph` with `issueKey` to verify reviewer identity, assigned workload, and cross-team blast radius.
4. **Enforce SHA-256 Workflow Release Gate**:
   - Never override `ESCALATED_HUMAN_REVIEW` or `BLOCKED` status autonomously, especially when `antiInjectionVeto` is armed (`<=5` vs `>=95` divergence or prompt-injection detection).
   - Once an authorized second-line Compliance/MLRO officer confirms four-eyes sign-off, invoke `record-compliance-decision` with `decision: "APPROVED"` and explicit `rationale` to append the SHA-256 hash link and unlock the Jira workflow Release Gate.
