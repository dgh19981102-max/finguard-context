# Privacy Policy — FinGuard Context

**Last Updated:** December 2026  
**Publisher:** FinGuard Studio (`dgh19981102@gmail.com`)

## 1. Runs on Atlassian Architecture (Zero External Egress)
FinGuard Context is built exclusively on the **Atlassian Forge** platform and is eligible for the **Runs on Atlassian** program. All backend compute, rule evaluation, and AI semantic analysis run inside Atlassian's cloud security boundary:
- **Zero external network egress:** FinGuard Context does not transmit Jira issue content, Confluence SOP documents, or user identifiers to any third-party servers or external LLM endpoints.
- **Native Forge LLM (`@forge/llm`):** AI semantic audits and Confluence SOP rule compilation run natively via Atlassian-hosted Claude models within Atlassian's managed infrastructure.

## 2. Data Accessed & Storage
FinGuard Context requests only the minimum scopes required to evaluate Jira and Confluence regulatory changes:
- **Jira Work & User Context (`read:jira-work`, `write:jira-work`, `read:jira-user`):** Evaluates issue summaries, descriptions, non-bot comments, labels, and workflow release gate properties (`finguard_gate`) when requested by an authorized user or issue trigger.
- **Confluence Policy Content (`read:confluence-content.summary`, `search:confluence`):** Matches and compiles institutional compliance SOP pages selected by your team.
- **Teamwork Graph (`read:graph:*:atlassian`):** Reads organizational context and workload within your Atlassian site for blast-radius assessment.
- **Atlassian Forge Storage (`storage:app`):** Stores compliance audit snapshots, user-configured institutional rules, policy strictness profile settings, and the SHA-256 hash-chained governance decision ledger directly inside your site's isolated Forge Key-Value Store (KVS).

## 3. Personal Data & Retention
FinGuard Context does **not** copy or persist Atlassian `AccountID` profiles or personal user databases on any external system. Governance records remain strictly inside your Atlassian Forge environment under your site administrator's control and are automatically inaccessible if the app is uninstalled.

## 4. Contact & Support
For questions, support requests, or data inquiries, please contact **FinGuard Studio** at **dgh19981102@gmail.com** or via our public GitHub repository issues page.
