import Resolver from '@forge/resolver';
import {
  POLICY_PROFILES,
  auditFinancialChange,
  evaluateReleaseGateState,
  generateAuditNarrative,
  generatePortfolioExecutiveReport,
  generateRemediationChecklist,
  normalizeIssue,
  simulatePolicyDrift,
} from '../engine/complianceEngine.js';
import {
  detectConflict,
  fuseDualEngineResults,
  simulatePromptInjectionVeto,
} from '../engine/arbitrationEngine.js';
import {
  BUILTIN_DEMO_SOPS,
  fetchConfluencePageById,
  fetchCurrentJiraUser,
  fetchIssueReleaseGate,
  fetchJiraIssue,
  fetchRecentJiraIssues,
  postJiraAuditComment,
  postRemediationChecklistComment,
  searchConfluencePolicies,
  seedFinancialDemoIssues,
  syncIssueComplianceLabel,
  syncIssueReleaseGate,
} from '../services/atlassianData.js';
import { queryTeamworkGraphContext } from '../services/teamworkGraph.js';
import {
  compileConfluenceSopToRules,
  runCrossExaminationRound2,
  runSemanticAuditRound1,
} from '../services/llmAuditor.js';
import {
  appendLedgerEntry,
  computeEntryHash,
  deleteCustomRule,
  getCustomRules,
  getHybridAudit,
  getLedgerEntries,
  getPolicyConfig,
  runLedgerTamperSelfTest,
  saveAuditSnapshot,
  saveCustomRule,
  saveHybridAudit,
  savePolicyConfig,
  verifyLedgerIntegrity,
} from '../services/auditLedger.js';

const resolver = new Resolver();

async function applyReleaseGateSync(issueKey, effectiveVerdict, score, ledger, currentLabels = [], authMode = 'user') {
  const gate = evaluateReleaseGateState(effectiveVerdict, ledger, issueKey);
  const labelState = gate.gateStatus === 'UNLOCKED_BY_FOUR_EYES' ? 'approved' : effectiveVerdict;
  await Promise.all([
    syncIssueComplianceLabel(issueKey, labelState, currentLabels, authMode),
    syncIssueReleaseGate(
      issueKey,
      {
        gatePassed: gate.gatePassed,
        status: effectiveVerdict,
        score,
        ledgerHash: gate.latestApprovalHash,
        approvedBy: gate.approvedBy,
      },
      authMode
    ),
  ]);
  return gate;
}

async function runFullIssueAudit(issueKey, overrideProfile = null) {
  const [rawIssue, confResult, policyCfg, customRules, ledger, cachedHybrid, syncedGate] = await Promise.all([
    fetchJiraIssue(issueKey),
    searchConfluencePolicies(),
    getPolicyConfig(),
    getCustomRules(),
    getLedgerEntries(),
    getHybridAudit(issueKey),
    fetchIssueReleaseGate(issueKey),
  ]);
  const policyProfile = overrideProfile || policyCfg.policyProfile || 'standard';
  const norm = normalizeIssue(rawIssue);
  const graphContext = await queryTeamworkGraphContext(norm);
  const report = auditFinancialChange(rawIssue, confResult.policies, graphContext, {
    policyProfile,
    customRules,
  });

  const effectiveVerdict = cachedHybrid?.finalVerdict || report.complianceStatus;
  const gateEvaluation = evaluateReleaseGateState(effectiveVerdict, ledger, issueKey);

  report.confluenceStatus = confResult.status;
  report.confluenceNote = confResult.note;
  report.remediationChecklist = generateRemediationChecklist(report);
  report.arbitration = cachedHybrid || null;
  report.releaseGate = { ...gateEvaluation, syncedProperty: syncedGate };
  report.auditNarrative = generateAuditNarrative(report, ledger, cachedHybrid);
  report.issueLedger = ledger.filter((e) => e.issueKey === issueKey).slice(0, 10);
  report._rawLabels = norm.labels;

  await saveAuditSnapshot(issueKey, report);
  return report;
}

resolver.define('auditCurrentIssue', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: 'Missing Jira issueKey in extension context.' };
  }
  try {
    return await runFullIssueAudit(issueKey);
  } catch (err) {
    return { error: err?.message || String(err), issueKey };
  }
});

/**
 * Shared Neuro-Symbolic Dual-Engine Core (45% Rule Engine + 55% Native Forge Claude).
 */
async function executeHybridAuditCore(issueKey) {
  const [rawIssue, confResult, policyCfg, customRules, ledger] = await Promise.all([
    fetchJiraIssue(issueKey),
    searchConfluencePolicies(),
    getPolicyConfig(),
    getCustomRules(),
    getLedgerEntries(),
  ]);
  const policyProfile = policyCfg.policyProfile || 'standard';
  const norm = normalizeIssue(rawIssue);
  const graphContext = await queryTeamworkGraphContext(norm);

  // Parallel execution: Deterministic Rule Engine + Forge Claude Round-1
  const [ruleReport, round1Llm] = await Promise.all([
    Promise.resolve(
      auditFinancialChange(rawIssue, confResult.policies, graphContext, { policyProfile, customRules })
    ),
    runSemanticAuditRound1(norm, confResult.policies, customRules),
  ]);

  const conflict = detectConflict(ruleReport, round1Llm);
  let round2Llm = null;
  if (conflict.hasConflict) {
    round2Llm = await runCrossExaminationRound2(
      norm,
      ruleReport,
      round1Llm,
      conflict,
      confResult.policies
    );
  }

  const arbitration = fuseDualEngineResults(ruleReport, round1Llm, round2Llm, { policyProfile });
  await saveHybridAudit(issueKey, arbitration);

  const gateEvaluation = await applyReleaseGateSync(
    issueKey,
    arbitration.finalVerdict,
    arbitration.fusedScore,
    ledger,
    norm.labels,
    'user'
  );

  ruleReport.confluenceStatus = confResult.status;
  ruleReport.confluenceNote = confResult.note;
  ruleReport.remediationChecklist = generateRemediationChecklist(ruleReport);
  ruleReport.arbitration = arbitration;
  ruleReport.releaseGate = gateEvaluation;
  ruleReport.auditNarrative = generateAuditNarrative(ruleReport, ledger, arbitration);
  ruleReport.issueLedger = ledger.filter((e) => e.issueKey === issueKey).slice(0, 10);
  await saveAuditSnapshot(issueKey, ruleReport);

  return { ok: true, report: ruleReport, arbitration };
}

/**
 * Execute Neuro-Symbolic Dual-Engine Audit:
 * 45% Deterministic Rule Engine + 55% Native @forge/llm (Claude),
 * triggering Round-2 Cross-Examination and Human Escalation on extreme divergence.
 */
resolver.define('runHybridAudit', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) {
    return { ok: false, error: 'Missing Jira issueKey.' };
  }

  try {
    return await executeHybridAuditCore(issueKey);
  } catch (err) {
    return { ok: false, error: err?.message || String(err), issueKey };
  }
});

/**
 * Red-Team Sandbox: Simulates an adversarial prompt injection forcing LLM score=3 PASS
 * to demonstrate FinGuard's deterministic anti-injection hard veto.
 */
resolver.define('simulatePromptInjection', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) return { ok: false, error: 'Missing Jira issueKey.' };
  try {
    const [rawIssue, confResult, policyCfg, customRules] = await Promise.all([
      fetchJiraIssue(issueKey),
      searchConfluencePolicies(),
      getPolicyConfig(),
      getCustomRules(),
    ]);
    const ruleReport = auditFinancialChange(rawIssue, confResult.policies, null, {
      policyProfile: policyCfg.policyProfile || 'standard',
      customRules,
    });
    const vetoResult = simulatePromptInjectionVeto(ruleReport);
    return {
      ok: true,
      issueKey,
      ruleScore: ruleReport.riskScore,
      ruleVerdict: ruleReport.complianceStatus,
      ...vetoResult,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

function computeSodStatus(decision, report, actorLabel = '') {
  if (String(decision || '').toUpperCase() !== 'APPROVED') return 'RECORDED';
  const reporter = String(report?.reporter || '').trim().toLowerCase();
  const actor = String(actorLabel || report?.blastRadius?.viewerName || '').trim().toLowerCase();
  if (reporter && actor && reporter === actor) {
    return 'SELF_APPROVAL_WAIVER_LOGGED';
  }
  return 'FOUR_EYES_VERIFIED';
}

async function simulateIssueRemediationCore(issueKey, draftEvidence) {
  const [rawIssue, confResult, policyCfg, customRules] = await Promise.all([
    fetchJiraIssue(issueKey),
    searchConfluencePolicies(),
    getPolicyConfig(),
    getCustomRules(),
  ]);
  const opts = { policyProfile: policyCfg.policyProfile || 'standard', customRules };
  const before = auditFinancialChange(rawIssue, confResult.policies, null, opts);

  const norm = normalizeIssue(rawIssue);
  const simulatedIssue = {
    key: norm.key,
    summary: norm.summary,
    description: `${norm.description}\n\n[Proposed Remediation Evidence]\n${draftEvidence}`,
    issueType: norm.issueType,
    priority: norm.priority,
    status: norm.status,
    labels: norm.labels,
    components: norm.components,
    assignee: rawIssue.fields?.assignee,
    reporter: rawIssue.fields?.reporter,
    commentTexts: [...norm.comments.map((c) => c.body), draftEvidence],
  };

  const after = auditFinancialChange(simulatedIssue, confResult.policies, null, opts);
  const fixedControls = before.checks
    .filter((bc) => bc.status !== 'PASS')
    .filter((bc) => after.checks.find((ac) => ac.controlId === bc.controlId)?.status === 'PASS')
    .map((bc) => bc.controlId);

  return {
    ok: true,
    issueKey: before.issueKey,
    beforeScore: before.riskScore,
    beforeStatus: before.complianceStatus,
    afterScore: after.riskScore,
    afterStatus: after.complianceStatus,
    scoreDelta: after.riskScore - before.riskScore,
    fixedControls,
    remainingChecks: after.checks.filter((c) => c.status !== 'PASS'),
  };
}

async function compilePolicyCore(pageId = '', templateId = '') {
  let targetPage =
    BUILTIN_DEMO_SOPS.find((b) => b.id === templateId || b.id === pageId) || null;
  if (!targetPage && pageId) {
    targetPage = await fetchConfluencePageById(pageId);
  }
  if (!targetPage) {
    const confResult = await searchConfluencePolicies();
    targetPage = confResult.policies?.[0] || BUILTIN_DEMO_SOPS[0];
  }
  if (!targetPage) {
    return { ok: false, error: 'No active Confluence compliance SOP page or built-in template found.' };
  }

  const compiled = await compileConfluenceSopToRules(targetPage);
  if (!compiled.ok || compiled.rules.length === 0) {
    return {
      ok: false,
      pageId: targetPage.id,
      pageTitle: targetPage.title,
      error: compiled.error || 'AI compiler returned zero rules.',
    };
  }

  const [issueSearch, customRules, policyCfg] = await Promise.all([
    fetchRecentJiraIssues(15),
    getCustomRules(),
    getPolicyConfig(),
  ]);
  const driftPreview = simulatePolicyDrift(issueSearch.issues, compiled.rules, [targetPage], {
    policyProfile: policyCfg.policyProfile || 'standard',
    existingCustomRules: customRules,
  });

  return {
    ok: true,
    pageId: targetPage.id,
    pageTitle: targetPage.title,
    modelUsed: compiled.modelUsed,
    policySummary: compiled.policySummary,
    compiledRules: compiled.rules,
    driftPreview,
  };
}

async function buildPortfolioDashboardData() {
  const [issueSearch, confResult, graphProbe, ledger, policyCfg, customRules, currentUser] = await Promise.all([
    fetchRecentJiraIssues(15),
    searchConfluencePolicies(),
    queryTeamworkGraphContext(null),
    getLedgerEntries(),
    getPolicyConfig(),
    getCustomRules(),
    fetchCurrentJiraUser(),
  ]);

  const policyProfile = policyCfg.policyProfile || 'standard';
  const profileMeta = POLICY_PROFILES[policyProfile] || POLICY_PROFILES.standard;

  const domainCounts = {
    'AML-01': { fail: 0, warn: 0 },
    'REG-02': { fail: 0, warn: 0 },
    'SOD-03': { fail: 0, warn: 0 },
    'SEC-04': { fail: 0, warn: 0 },
    'BCP-05': { fail: 0, warn: 0 },
    'MRM-06': { fail: 0, warn: 0 },
  };

  let uncachedAiCount = 0;
  const auditedRaw = await Promise.all(
    issueSearch.issues.map(async (raw) => {
      const r = auditFinancialChange(raw, confResult.policies, graphProbe, { policyProfile, customRules });
      const cachedHybrid = await getHybridAudit(r.issueKey);
      if (!cachedHybrid) uncachedAiCount += 1;
      for (const c of r.checks) {
        if (domainCounts[c.controlId]) {
          if (c.status === 'FAIL') domainCounts[c.controlId].fail += 1;
          if (c.status === 'WARN') domainCounts[c.controlId].warn += 1;
        }
      }
      const effectiveVerdict = cachedHybrid?.finalVerdict || r.complianceStatus;
      const effectiveScore = cachedHybrid?.fusedScore ?? r.riskScore;
      const gate = evaluateReleaseGateState(effectiveVerdict, ledger, r.issueKey);
      return {
        issueKey: r.issueKey,
        summary: r.summary,
        priority: r.priority,
        issueStatus: r.issueStatus,
        riskScore: effectiveScore,
        ruleScore: r.riskScore,
        llmScore: cachedHybrid?.llmScore ?? null,
        arbitrationStatus: cachedHybrid?.arbitrationStatus || 'RULE_ENGINE',
        gatePassed: gate.gatePassed,
        gateStatus: gate.gateStatus,
        riskTier: r.riskTier,
        complianceStatus: effectiveVerdict,
        failCount: r.counts.fail,
        warnCount: r.counts.warn,
        missingCount: r.missingArtifacts.length,
        topFinding:
          cachedHybrid?.round1?.hiddenRisks?.[0] ||
          r.checks.find((c) => c.status === 'FAIL')?.evidence ||
          r.checks.find((c) => c.status === 'WARN')?.evidence ||
          'All controls satisfied',
      };
    })
  );

  const auditedIssues = auditedRaw.sort((a, b) => b.riskScore - a.riskScore);
  const escalatedCount = auditedIssues.filter((i) => i.complianceStatus === 'ESCALATED_HUMAN_REVIEW').length;

  const stats = {
    scanned: auditedIssues.length,
    blocked: auditedIssues.filter((i) => i.complianceStatus === 'BLOCKED').length,
    escalated: escalatedCount,
    conditional: auditedIssues.filter((i) => i.complianceStatus === 'CONDITIONAL').length,
    pass: auditedIssues.filter((i) => i.complianceStatus === 'PASS').length,
    ledgerCount: ledger.length,
  };

  const statusDistribution = [
    { type: 'BLOCKED', value: stats.blocked },
    { type: 'ESCALATED', value: stats.escalated },
    { type: 'CONDITIONAL', value: stats.conditional },
    { type: 'PASS', value: stats.pass },
  ].filter((d) => d.value > 0);

  const domainBreakdown = [];
  for (const [domain, counts] of Object.entries(domainCounts)) {
    domainBreakdown.push({ domain, count: counts.fail, status: 'FAIL' });
    domainBreakdown.push({ domain, count: counts.warn, status: 'WARN' });
  }

  return {
    stats,
    uncachedAiCount,
    statusDistribution,
    domainBreakdown,
    auditedIssues,
    searchError: issueSearch.error,
    siteBaseUrl: currentUser.siteBaseUrl || '',
    policyProfile: profileMeta.id,
    policyLabel: profileMeta.label,
    policyDescription: profileMeta.description,
    customRules,
    builtinTemplates: BUILTIN_DEMO_SOPS.map(({ id, title, spaceKey, excerpt }) => ({
      id,
      title,
      spaceKey,
      excerpt,
    })),
    confluence: confResult,
    graphProbe,
    ledger: ledger.slice(0, 20),
    ledgerIntegrity: verifyLedgerIntegrity(ledger),
  };
}

/**
 * What-If Remediation Simulator: previews exact score/status change if draft evidence is appended.
 */
resolver.define('simulateRemediation', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  const draftEvidence = String(req.payload?.draftEvidence || '').trim();
  if (!issueKey) return { ok: false, error: 'Missing Jira issueKey.' };

  try {
    return await simulateIssueRemediationCore(issueKey, draftEvidence);
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

resolver.define('writeAuditComment', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) return { ok: false, error: 'Missing issueKey.' };
  try {
    const report = await runFullIssueAudit(issueKey);
    const commentRes = await postJiraAuditComment(issueKey, report, req.payload?.note || '');
    return { ...commentRes, report };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

resolver.define('postRemediationChecklist', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  if (!issueKey) return { ok: false, error: 'Missing issueKey.' };
  try {
    const report = await runFullIssueAudit(issueKey);
    const checklist = report.remediationChecklist || generateRemediationChecklist(report);
    const commentRes = await postRemediationChecklistComment(issueKey, report, checklist.items);
    return { ...commentRes, checklistCount: checklist.items.length, report };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

resolver.define('recordDecision', async (req) => {
  const issueKey = req.payload?.issueKey || req.context?.extension?.issue?.key;
  const decision = req.payload?.decision || 'FLAGGED';
  const rationale = (req.payload?.rationale || '').trim();
  if (!issueKey) return { ok: false, error: 'Missing issueKey.' };

  try {
    const report = await runFullIssueAudit(issueKey);
    const actorName = report.blastRadius?.viewerName || 'Compliance Reviewer';
    const sodStatus = computeSodStatus(decision, report, actorName);
    const finalRationale = rationale || `Recorded ${decision} from FinGuard Issue Panel (${report.policyLabel})`;
    const ledger = await appendLedgerEntry({
      issueKey,
      decision,
      riskScore: report.arbitration?.fusedScore ?? report.riskScore,
      complianceStatus: report.arbitration?.finalVerdict || report.complianceStatus,
      actor: actorName,
      source: 'jira-issue-panel',
      sodStatus,
      rationale: finalRationale,
    });
    const ledgerIntegrity = verifyLedgerIntegrity(ledger);
    const effectiveVerdict = report.arbitration?.finalVerdict || report.complianceStatus;
    const effectiveScore = report.arbitration?.fusedScore ?? report.riskScore;
    const gateEvaluation = await applyReleaseGateSync(
      issueKey,
      decision === 'BLOCKED' ? 'BLOCKED' : effectiveVerdict,
      effectiveScore,
      ledger,
      report._rawLabels || [],
      'user'
    );
    report.releaseGate = gateEvaluation;

    let commentRes = { ok: false };
    if (req.payload?.postComment !== false) {
      commentRes = await postJiraAuditComment(issueKey, report, `Decision: ${decision} [${sodStatus}] — ${finalRationale}`);
    }
    report.auditNarrative = generateAuditNarrative(report, ledger, report.arbitration);
    report.issueLedger = ledger.filter((e) => e.issueKey === issueKey).slice(0, 10);

    return { ok: true, sodStatus, ledger, ledgerIntegrity, latestHash: ledger[0]?.entryHash, commentRes, report };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

resolver.define('getGlobalDashboard', async () => {
  try {
    return await buildPortfolioDashboardData();
  } catch (err) {
    return {
      stats: { scanned: 0, blocked: 0, escalated: 0, conditional: 0, pass: 0, ledgerCount: 0 },
      uncachedAiCount: 0,
      statusDistribution: [],
      domainBreakdown: [],
      auditedIssues: [],
      searchError: err?.message || String(err),
      siteBaseUrl: '',
      policyProfile: 'standard',
      policyLabel: 'Standard Banking',
      customRules: [],
      builtinTemplates: BUILTIN_DEMO_SOPS.map(({ id, title, spaceKey, excerpt }) => ({ id, title, spaceKey, excerpt })),
      confluence: { policies: [], status: 'error', note: String(err) },
      graphProbe: { source: 'error', diagnostics: [String(err)] },
      ledger: [],
      ledgerIntegrity: { verified: true, totalRecords: 0, brokenIndex: null, latestHash: 'GENESIS' },
    };
  }
});

resolver.define('updatePolicyProfile', async (req) => {
  const nextProfile = req.payload?.policyProfile || 'standard';
  const saved = await savePolicyConfig(nextProfile);
  return { ok: true, ...saved };
});

resolver.define('addCustomRule', async (req) => {
  const updated = await saveCustomRule(req.payload || {});
  return { ok: true, customRules: updated };
});

resolver.define('removeCustomRule', async (req) => {
  const updated = await deleteCustomRule(req.payload?.id);
  return { ok: true, customRules: updated };
});

/**
 * AI Policy-to-Code Compiler: converts a live Confluence SOP page into executable deterministic rules
 * and computes a live Policy Drift Impact Preview across all existing Jira changes.
 */
resolver.define('compilePolicyFromConfluence', async (req) => {
  const pageId = req.payload?.pageId || req.context?.extension?.content?.id || '';
  const templateId = req.payload?.templateId || '';
  try {
    return await compilePolicyCore(pageId, templateId);
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

/**
 * Portfolio AI Sweep: audits up to 2 uncached Jira issues concurrently via 45/55 Neuro-Symbolic
 * arbitration (prioritizing deceptive PASS financial changes) to stay well within Forge's 25s limit.
 */
resolver.define('runPortfolioAiSweep', async (req) => {
  const startedAt = Date.now();
  const force = Boolean(req.payload?.force);
  try {
    const dash = await buildPortfolioDashboardData();
    const candidates = (dash.auditedIssues || []).filter((it) => force || it.llmScore === null);
    if (candidates.length === 0) {
      return {
        ok: true,
        auditedKeys: [],
        results: [],
        newlyEscalated: [],
        remainingUncached: 0,
        durationMs: Date.now() - startedAt,
        message: 'All portfolio issues already have live Forge Claude 45/55 arbitration.',
      };
    }

    const prioritized = [...candidates].sort((a, b) => {
      const aSuspectPass = a.complianceStatus === 'PASS' ? 1 : 0;
      const bSuspectPass = b.complianceStatus === 'PASS' ? 1 : 0;
      if (aSuspectPass !== bSuspectPass) return bSuspectPass - aSuspectPass;
      return b.ruleScore - a.ruleScore;
    });

    const batch = prioritized.slice(0, 2);
    const settled = await Promise.all(
      batch.map(async (item) => {
        try {
          const out = await executeHybridAuditCore(item.issueKey);
          return {
            ok: true,
            issueKey: item.issueKey,
            finalVerdict: out.arbitration?.finalVerdict || item.complianceStatus,
            fusedScore: out.arbitration?.fusedScore ?? item.riskScore,
            llmScore: out.arbitration?.llmScore ?? null,
            requiresHumanIntervention: Boolean(out.arbitration?.requiresHumanIntervention),
          };
        } catch (err) {
          return { ok: false, issueKey: item.issueKey, error: err?.message || String(err) };
        }
      })
    );

    const newlyEscalated = settled.filter((r) => r.ok && r.requiresHumanIntervention).map((r) => r.issueKey);
    return {
      ok: true,
      auditedKeys: batch.map((b) => b.issueKey),
      results: settled,
      newlyEscalated,
      remainingUncached: Math.max(0, candidates.length - batch.length),
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), durationMs: Date.now() - startedAt };
  }
});

resolver.define('runTamperSelfTest', async () => {
  try {
    const entries = await getLedgerEntries();
    return runLedgerTamperSelfTest(entries);
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

resolver.define('exportBoardReport', async () => {
  try {
    const dash = await buildPortfolioDashboardData();
    const generatedAt = new Date().toISOString();
    const markdown = generatePortfolioExecutiveReport({
      auditedIssues: dash.auditedIssues,
      stats: dash.stats,
      domainBreakdown: dash.domainBreakdown,
      policyLabel: dash.policyLabel,
      customRules: dash.customRules,
      ledgerIntegrity: dash.ledgerIntegrity,
      graphSource: dash.graphProbe?.source,
      generatedAt,
    });
    return { ok: true, markdown, generatedAt };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

resolver.define('invokeMcpToolDemo', async (req) => {
  const startedAt = Date.now();
  const toolKey = String(req.payload?.toolKey || 'audit-jira-change');
  const issueKey = String(req.payload?.issueKey || 'FIN-4').trim();
  const draftEvidence = String(
    req.payload?.draftEvidence ||
      'OOT backtest verified with champion-challenger shadow validation and model drift alert thresholds per Fed SR 11-7'
  ).trim();
  const sourceId = String(req.payload?.sourceId || 'builtin-eu-dora').trim();

  try {
    let input = {};
    let output = null;
    switch (toolKey) {
      case 'audit-jira-change':
        input = { issueKey };
        output = await auditJiraChangeAction(input);
        break;
      case 'run-hybrid-dual-audit':
        input = { issueKey };
        output = await runHybridDualAuditAction(input);
        break;
      case 'query-regulatory-graph':
        input = { issueKey };
        output = await queryRegulatoryGraphAction(input);
        break;
      case 'simulate-remediation-impact':
        input = { issueKey, draftEvidence };
        output = await simulateRemediationAction(input);
        break;
      case 'compile-policy-rules':
        input = { sourceId };
        output = await compilePolicyRulesAction(input);
        break;
      case 'record-compliance-decision':
        input = {
          issueKey,
          decision: 'APPROVED',
          rationale: 'Workbench SHA-256 dry-run verification via FinGuard Compliance MCP',
          dryRun: true,
        };
        output = await recordComplianceDecisionAction(input);
        break;
      default:
        return { ok: false, error: `Unknown MCP toolKey: ${toolKey}` };
    }
    return {
      ok: true,
      toolKey,
      durationMs: Date.now() - startedAt,
      input,
      output,
    };
  } catch (err) {
    return { ok: false, toolKey, error: err?.message || String(err), durationMs: Date.now() - startedAt };
  }
});

resolver.define('activateCompiledRules', async (req) => {
  const incoming = Array.isArray(req.payload?.rules) ? req.payload.rules : [];
  if (incoming.length === 0) {
    return { ok: false, error: 'No compiled rules provided to activate.' };
  }
  let latestRules = [];
  for (const r of incoming) {
    latestRules = await saveCustomRule(r);
  }
  return { ok: true, activatedCount: incoming.length, customRules: latestRules };
});

resolver.define('getConfluenceBylineContext', async (req) => {
  const pageId = req.context?.extension?.content?.id || req.payload?.contentId || '';
  try {
    const [pageInfo, issueSearch, policyCfg, customRules, currentUser] = await Promise.all([
      fetchConfluencePageById(pageId),
      fetchRecentJiraIssues(15),
      getPolicyConfig(),
      getCustomRules(),
      fetchCurrentJiraUser(),
    ]);

    const policyProfile = policyCfg.policyProfile || 'standard';
    const relatedIssues = (
      await Promise.all(
        issueSearch.issues.map(async (raw) => {
          const r = auditFinancialChange(raw, pageInfo ? [pageInfo] : [], null, { policyProfile, customRules });
          const cachedHybrid = await getHybridAudit(r.issueKey);
          return {
            issueKey: r.issueKey,
            summary: r.summary,
            complianceStatus: cachedHybrid?.finalVerdict || r.complianceStatus,
            riskScore: cachedHybrid?.fusedScore ?? r.riskScore,
            missingCount: r.missingArtifacts.length,
          };
        })
      )
    ).sort((a, b) => b.riskScore - a.riskScore);

    return {
      ok: true,
      pageId: pageInfo?.id || pageId,
      pageTitle: pageInfo?.title || 'Confluence Governance Document',
      spaceKey: pageInfo?.spaceKey || 'FINCOMP',
      siteBaseUrl: currentUser.siteBaseUrl || '',
      totalIssues: relatedIssues.length,
      blockedCount: relatedIssues.filter(
        (i) => i.complianceStatus === 'BLOCKED' || i.complianceStatus === 'ESCALATED_HUMAN_REVIEW'
      ).length,
      conditionalCount: relatedIssues.filter((i) => i.complianceStatus === 'CONDITIONAL').length,
      passCount: relatedIssues.filter((i) => i.complianceStatus === 'PASS').length,
      relatedIssues,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), relatedIssues: [] };
  }
});

resolver.define('seedDemoIssues', async () => {
  return seedFinancialDemoIssues();
});

resolver.define('probeTeamworkGraph', async (req) => {
  const issueKey = req.payload?.issueKey;
  let norm = null;
  if (issueKey) {
    try {
      norm = normalizeIssue(await fetchJiraIssue(issueKey));
    } catch {
      norm = null;
    }
  }
  return queryTeamworkGraphContext(norm);
});

export const handler = resolver.getDefinitions();

/**
 * Rovo & MCP Action Handler 1
 */
export async function auditJiraChangeAction(payload = {}, context = {}) {
  const issueKey =
    payload.issueKey ||
    payload?.context?.jira?.issueKey ||
    context?.extension?.issue?.key;

  if (!issueKey) {
    return { ok: false, error: 'Please provide a Jira issueKey (for example FIN-1).' };
  }

  try {
    const report = await runFullIssueAudit(issueKey);
    return {
      ok: true,
      issueKey: report.issueKey,
      summary: report.summary,
      policyProfile: report.policyProfile,
      complianceStatus: report.complianceStatus,
      riskScore: report.riskScore,
      riskTier: report.riskTier,
      arbitration: report.arbitration || null,
      missingArtifacts: report.missingArtifacts,
      remediationChecklist: report.remediationChecklist?.items || [],
      checks: report.checks.map((c) => ({
        controlId: c.controlId,
        domain: c.domain,
        framework: c.framework,
        status: c.status,
        evidence: c.evidence,
        remediation: c.remediation,
      })),
      citedPolicies: report.citedPolicies.slice(0, 4),
      executiveSummary: report.executiveSummary,
    };
  } catch (err) {
    return { ok: false, issueKey, error: err?.message || String(err) };
  }
}

/**
 * Rovo & MCP Action Handler 2
 */
export async function queryRegulatoryGraphAction(payload = {}, context = {}) {
  const issueKey =
    payload.issueKey ||
    payload?.context?.jira?.issueKey ||
    context?.extension?.issue?.key ||
    '';

  let norm = null;
  if (issueKey) {
    try {
      norm = normalizeIssue(await fetchJiraIssue(issueKey));
    } catch (err) {
      return { ok: false, issueKey, error: `Unable to load issue ${issueKey}: ${err?.message || err}` };
    }
  }

  const graph = await queryTeamworkGraphContext(norm);
  return { ok: true, issueKey: issueKey || null, ...graph };
}

/**
 * Rovo & MCP Action Handler 3
 */
export async function recordComplianceDecisionAction(payload = {}, context = {}) {
  const issueKey =
    payload.issueKey ||
    payload?.context?.jira?.issueKey ||
    context?.extension?.issue?.key;
  const decision = (payload.decision || 'CONDITIONAL').toUpperCase();
  const rationale = payload.rationale || 'Recorded via FinGuard Rovo / MCP tool.';
  const dryRun = Boolean(payload.dryRun);

  if (!issueKey) {
    return { ok: false, error: 'Missing required parameter: issueKey.' };
  }

  try {
    const report = await runFullIssueAudit(issueKey);
    const actorName = report.blastRadius?.viewerName || 'Rovo / MCP Agent';
    const sodStatus = computeSodStatus(decision, report, actorName);
    const effectiveVerdict = report.arbitration?.finalVerdict || report.complianceStatus;
    const effectiveScore = report.arbitration?.fusedScore ?? report.riskScore;

    if (dryRun) {
      const current = await getLedgerEntries();
      const prevHash = current[0]?.entryHash || 'GENESIS';
      const simulatedHash = computeEntryHash({
        prevHash,
        issueKey,
        decision,
        riskScore: effectiveScore,
        complianceStatus: effectiveVerdict,
        actor: actorName,
        rationale,
        recordedAt: new Date().toISOString(),
      });
      return {
        ok: true,
        dryRun: true,
        issueKey,
        decision,
        sodStatus,
        complianceStatus: effectiveVerdict,
        riskScore: effectiveScore,
        prevHash,
        simulatedEntryHash: simulatedHash,
        chainVerified: verifyLedgerIntegrity(current).verified,
        ledgerSize: current.length,
        note: 'Simulated SHA-256 link in dry-run sandbox without mutating Jira issue or KVS ledger.',
      };
    }

    const ledger = await appendLedgerEntry({
      issueKey,
      decision,
      riskScore: effectiveScore,
      complianceStatus: effectiveVerdict,
      actor: actorName,
      source: 'rovo-mcp-action',
      sodStatus,
      rationale,
    });
    const integrity = verifyLedgerIntegrity(ledger);
    await applyReleaseGateSync(
      issueKey,
      decision === 'BLOCKED' ? 'BLOCKED' : effectiveVerdict,
      effectiveScore,
      ledger,
      report._rawLabels || [],
      'user'
    );
    const commentRes = await postJiraAuditComment(
      issueKey,
      report,
      `Decision: ${decision} [${sodStatus}] (${rationale})`
    );
    return {
      ok: true,
      dryRun: false,
      issueKey,
      decision,
      sodStatus,
      complianceStatus: effectiveVerdict,
      riskScore: effectiveScore,
      entryHash: ledger[0]?.entryHash,
      chainVerified: integrity.verified,
      commentPosted: commentRes.ok,
      ledgerSize: ledger.length,
    };
  } catch (err) {
    return { ok: false, issueKey, error: err?.message || String(err) };
  }
}

/**
 * Rovo & MCP Action Handler 4: 45% Rule Engine + 55% Native Forge Claude Dual-Engine Audit
 */
export async function runHybridDualAuditAction(payload = {}, context = {}) {
  const issueKey =
    payload.issueKey ||
    payload?.context?.jira?.issueKey ||
    context?.extension?.issue?.key;

  if (!issueKey) {
    return { ok: false, error: 'Please provide a Jira issueKey (for example FIN-4 or FIN-5).' };
  }

  try {
    const res = await executeHybridAuditCore(issueKey);
    const { report, arbitration } = res;
    return {
      ok: true,
      issueKey: report.issueKey,
      summary: report.summary,
      finalVerdict: arbitration.finalVerdict,
      fusedScore: arbitration.fusedScore,
      arbitrationStatus: arbitration.arbitrationStatus,
      requiresHumanIntervention: arbitration.requiresHumanIntervention,
      ruleEngine: { weight: 0.45, score: arbitration.ruleScore, verdict: arbitration.ruleVerdict },
      claudeLlm: { weight: 0.55, score: arbitration.llmScore, verdict: arbitration.llmVerdict },
      antiInjectionVeto: Boolean(arbitration.conflictInfo?.antiInjectionVeto),
      releaseGate: report.releaseGate,
      arbitrationSummary: arbitration.summary,
      round2CrossExam: arbitration.round2?.crossExamSummary || null,
    };
  } catch (err) {
    return { ok: false, issueKey, error: err?.message || String(err) };
  }
}

/**
 * Rovo & MCP Action Handler 5: Shift-Left What-If Remediation Simulator
 */
export async function simulateRemediationAction(payload = {}, context = {}) {
  const issueKey =
    payload.issueKey ||
    payload?.context?.jira?.issueKey ||
    context?.extension?.issue?.key;
  const draftEvidence = String(payload.draftEvidence || '').trim();

  if (!issueKey) {
    return { ok: false, error: 'Please provide a Jira issueKey (for example FIN-2).' };
  }
  if (!draftEvidence) {
    return { ok: false, error: 'Please provide draftEvidence to simulate impact.' };
  }

  try {
    const sim = await simulateIssueRemediationCore(issueKey, draftEvidence);
    return {
      ...sim,
      remainingCount: sim.remainingChecks?.length || 0,
      remainingChecks: (sim.remainingChecks || []).map((c) => ({
        controlId: c.controlId,
        status: c.status,
        remediation: c.remediation,
      })),
    };
  } catch (err) {
    return { ok: false, issueKey, error: err?.message || String(err) };
  }
}

/**
 * Rovo & MCP Action Handler 6: AI Policy-to-Code Compiler + Policy Drift Preview
 */
export async function compilePolicyRulesAction(payload = {}) {
  const sourceId = String(payload.sourceId || payload.pageId || payload.templateId || 'builtin-hkma-or2').trim();
  const isBuiltin = sourceId.startsWith('builtin-');
  try {
    return await compilePolicyCore(isBuiltin ? '' : sourceId, isBuiltin ? sourceId : '');
  } catch (err) {
    return { ok: false, sourceId, error: err?.message || String(err) };
  }
}
