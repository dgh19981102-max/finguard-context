import { auditFinancialChange, evaluateReleaseGateState } from '../engine/complianceEngine.js';
import { syncIssueComplianceLabel, syncIssueReleaseGate } from '../services/atlassianData.js';
import { getCustomRules, getHybridAudit, getLedgerEntries, getPolicyConfig, saveAuditSnapshot } from '../services/auditLedger.js';

/**
 * Background Forge Trigger executed automatically whenever a Jira issue is created or updated.
 * Evaluates deterministic controls, saves a snapshot in Forge KVS, and applies compliance label
 * and workflow Release Gate property safely (with anti-loop check inside syncIssueComplianceLabel).
 */
export async function runIssueTrigger(event) {
  const issue = event?.issue;
  const issueKey = issue?.key;
  if (!issueKey) {
    console.log('FinGuard trigger ignored event without issue key.');
    return;
  }

  try {
    const [policyCfg, customRules, ledger, cachedHybrid] = await Promise.all([
      getPolicyConfig(),
      getCustomRules(),
      getLedgerEntries(),
      getHybridAudit(issueKey),
    ]);
    const report = auditFinancialChange(issue, [], null, {
      policyProfile: policyCfg.policyProfile || 'standard',
      customRules,
    });
    await saveAuditSnapshot(issueKey, report);

    const effectiveVerdict = cachedHybrid?.finalVerdict || report.complianceStatus;
    const effectiveScore = cachedHybrid?.fusedScore ?? report.riskScore;
    const gate = evaluateReleaseGateState(effectiveVerdict, ledger, issueKey);
    const labelState = gate.gateStatus === 'UNLOCKED_BY_FOUR_EYES' ? 'approved' : effectiveVerdict;

    const existingLabels = Array.isArray(issue?.fields?.labels) ? issue.fields.labels : [];
    const [labelRes, gateRes] = await Promise.all([
      syncIssueComplianceLabel(issueKey, labelState, existingLabels, 'app'),
      syncIssueReleaseGate(
        issueKey,
        {
          gatePassed: gate.gatePassed,
          status: effectiveVerdict,
          score: effectiveScore,
          ledgerHash: gate.latestApprovalHash,
          approvedBy: gate.approvedBy,
        },
        'app'
      ),
    ]);
    console.log(
      `FinGuard auto-trigger audited ${issueKey}: ${effectiveVerdict} (${effectiveScore}/100), gate=${gate.gateStatus}, labelSync=${JSON.stringify(labelRes)}, gateSync=${JSON.stringify(gateRes.ok)}`
    );
  } catch (err) {
    console.error(`FinGuard trigger error for ${issueKey}:`, err?.message || err);
  }
}
