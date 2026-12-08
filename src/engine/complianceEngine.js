/**
 * FinGuard Context - Deterministic Financial Regulatory Change Audit Engine (v3.0)
 *
 * Pure, side-effect-free engine that evaluates Jira financial/risk/payment change requests
 * against 6 banking & fintech compliance control domains plus user-defined institutional rules,
 * supports configurable strictness profiles, generates remediation checklists, and exports narratives.
 */

export const POLICY_PROFILES = {
  strict: {
    id: 'strict',
    label: 'Strict HKMA-MAS',
    blockedScoreThreshold: 45,
    conditionalScoreThreshold: 18,
    description: 'Zero-tolerance tier for HKMA SPM OR-2 / MAS TRM regulated production changes.',
  },
  standard: {
    id: 'standard',
    label: 'Standard Banking',
    blockedScoreThreshold: 60,
    conditionalScoreThreshold: 25,
    description: 'Balanced SOX 404 / FATF / SR 11-7 governance thresholds for financial institutions.',
  },
  advisory: {
    id: 'advisory',
    label: 'Advisory / Sandbox',
    blockedScoreThreshold: 75,
    conditionalScoreThreshold: 40,
    description: 'Relaxed early-stage review thresholds for internal sandbox prototypes.',
  },
};

export function resolvePolicyProfile(profileKey = 'standard') {
  const key = String(profileKey || 'standard').toLowerCase();
  return POLICY_PROFILES[key] || POLICY_PROFILES.standard;
}

export const REGULATORY_BASELINES = [
  {
    id: 'HKMA-OR2',
    title: 'HKMA SPM OR-2: Operational Resilience & Change Governance',
    framework: 'HKMA SPM OR-2 / DORA Art.11',
    summary:
      'Critical payment, clearing, and risk threshold changes require pre-change impact assessment, rollback runbooks, and circuit breakers.',
    sourceType: 'built-in-regulatory-baseline',
  },
  {
    id: 'FATF-AML',
    title: 'FATF Rec. 10/16 & HKMA AMLO: Customer Due Diligence & Wire Controls',
    framework: 'FATF / HKMA AMLO / BSA 31 CFR 1020',
    summary:
      'Changes affecting transaction limits, cross-border screening, or KYC/EDD triggers must preserve sanctions screening and STR alert rules.',
    sourceType: 'built-in-regulatory-baseline',
  },
  {
    id: 'SOX-SOD',
    title: 'SOX Sec. 404 & HKMA IC-1: Segregation of Duties (Four-Eyes)',
    framework: 'SOX 404 / HKMA IC-1',
    summary:
      'Requester and implementer/approver must be separated; production financial changes require documented compliance/peer sign-off.',
    sourceType: 'built-in-regulatory-baseline',
  },
  {
    id: 'SEC-17A4',
    title: 'SEC Rule 17a-4 & PCI-DSS Req 3/10: Audit Trail & Data Protection',
    framework: 'SEC 17a-4 / PCI-DSS v4.0 / GDPR',
    summary:
      'Financial records, PII, and risk parameter mutations must maintain immutable audit logs, encryption in transit/at rest, and zero plaintext secrets.',
    sourceType: 'built-in-regulatory-baseline',
  },
  {
    id: 'FED-SR11-7',
    title: 'Federal Reserve SR 11-7 & HKMA GenAI Circular: Model Risk Management',
    framework: 'Fed SR 11-7 / PRA SS1/23',
    summary:
      'Updates to credit/fraud scoring models, AI decisioning, or rule-engine weights require out-of-time backtesting, shadow run, and drift thresholds.',
    sourceType: 'built-in-regulatory-baseline',
  },
];

function isFinGuardBotComment(text) {
  const trimmed = String(text || '').trim().toLowerCase();
  return (
    trimmed.startsWith('[finguard compliance audit') ||
    trimmed.startsWith('[finguard remediation checklist')
  );
}

/**
 * Recursively flatten Jira Atlassian Document Format (ADF) nodes or string values to plain text.
 *
 * @param {unknown} node - ADF object, array, or plain string.
 * @returns {string} Extracted plain text.
 */
export function extractAdfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node.map(extractAdfText).filter(Boolean).join(' ');
  }
  if (typeof node === 'object') {
    const parts = [];
    if (typeof node.text === 'string') parts.push(node.text);
    if (Array.isArray(node.content)) parts.push(extractAdfText(node.content));
    return parts.filter(Boolean).join(' ');
  }
  return '';
}

/**
 * Normalize either a raw Jira REST API v3 issue payload or a flat issue object.
 * Filters out FinGuard automated audit/checklist bot comments so remediation hints
 * do not pollute evidence matching.
 *
 * @param {object} rawIssue - Jira REST API response or simplified mock issue object.
 * @returns {object} Normalized issue fields ready for deterministic analysis.
 */
export function normalizeIssue(rawIssue = {}) {
  const fields = rawIssue.fields || rawIssue;
  const description = extractAdfText(fields.description);

  let comments = [];
  if (Array.isArray(fields.comment?.comments)) {
    comments = fields.comment.comments
      .map((c) => ({
        author: c.author?.displayName || c.author?.accountId || 'unknown',
        body: extractAdfText(c.body),
      }))
      .filter((c) => !isFinGuardBotComment(c.body));
  } else if (Array.isArray(rawIssue.commentTexts)) {
    comments = rawIssue.commentTexts
      .map((txt) => ({ author: 'reviewer', body: String(txt || '') }))
      .filter((c) => !isFinGuardBotComment(c.body));
  }

  const labels = Array.isArray(fields.labels) ? fields.labels.map(String) : [];
  const components = Array.isArray(fields.components)
    ? fields.components.map((c) => (typeof c === 'string' ? c : c.name)).filter(Boolean)
    : [];

  const assigneeId = fields.assignee?.accountId || fields.assignee?.emailAddress || fields.assignee?.displayName || fields.assignee || '';
  const reporterId = fields.reporter?.accountId || fields.reporter?.emailAddress || fields.reporter?.displayName || fields.reporter || '';

  const combinedText = [
    fields.summary || rawIssue.summary || '',
    description,
    labels.join(' '),
    components.join(' '),
    comments.map((c) => `${c.author}: ${c.body}`).join(' '),
  ]
    .filter(Boolean)
    .join('\n')
    .trim();

  return {
    key: rawIssue.key || fields.key || 'UNASSIGNED',
    summary: fields.summary || rawIssue.summary || '(Untitled Change Request)',
    description,
    issueType: fields.issuetype?.name || fields.issueType || 'Task',
    priority: fields.priority?.name || fields.priority || 'Medium',
    status: fields.status?.name || fields.status || 'Open',
    labels,
    components,
    assigneeName: fields.assignee?.displayName || (typeof fields.assignee === 'string' ? fields.assignee : 'Unassigned'),
    reporterName: fields.reporter?.displayName || (typeof fields.reporter === 'string' ? fields.reporter : 'Unknown'),
    assigneeId: String(assigneeId || ''),
    reporterId: String(reporterId || ''),
    comments,
    combinedText,
  };
}

function hasAny(textLower, keywords) {
  return keywords.filter((kw) => textLower.includes(kw));
}

function parseKeywordList(input) {
  if (Array.isArray(input)) {
    return input.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
  }
  return String(input || '')
    .split(/[,;\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function matchPoliciesForCheck(policies, keywords) {
  if (!Array.isArray(policies) || policies.length === 0) return [];
  return policies.filter((p) => {
    const hay = `${p.title || ''} ${p.excerpt || ''} ${p.spaceKey || ''}`.toLowerCase();
    return keywords.some((kw) => hay.includes(kw));
  });
}

/**
 * Execute deterministic 6-domain financial regulatory compliance audit + custom institutional rules.
 * Calibrated so clean low-risk tickets score 2 (<= 5 extreme-compliant band) and severe multi-violation
 * tickets can reach 95-100 (extreme-blocked band).
 *
 * @param {object} rawIssue - Jira REST issue object or normalized issue payload.
 * @param {Array<object>} [confluencePolicies=[]] - Confluence policy pages found via CQL.
 * @param {object|null} [graphContext=null] - Teamwork Graph blast-radius summary.
 * @param {object} [options={}] - `{ policyProfile: 'standard'|'strict'|'advisory', customRules: Array }`.
 * @returns {object} Structured audit report with score, status, checks, citations, and summary.
 */
export function auditFinancialChange(rawIssue, confluencePolicies = [], graphContext = null, options = {}) {
  const issue = normalizeIssue(rawIssue);
  const profile = resolvePolicyProfile(options?.policyProfile);
  const customRules = Array.isArray(options?.customRules) ? options.customRules : [];
  const textLower = issue.combinedText.toLowerCase();
  const checks = [];
  const missingArtifacts = [];
  let riskScore = 2; // Calibrated baseline so clean compliant changes fall in <= 5 band

  // 1. AML / KYC & Transaction Limit Controls (AML-01)
  const amlDomainHits = hasAny(textLower, [
    'payment', 'transfer', 'cross-border', 'wire', 'threshold', 'limit', 'aml', 'kyc',
    'sanction', 'screening', 'wallet', 'settlement', 'remittance', 'fx', 'crypto',
    '支付', '跨境', '限额', '风控', '洗钱',
  ]);
  const amlAntiPatternHits = hasAny(textLower, [
    'bypass aml', 'skip kyc', 'disable screening', 'waive sanction', 'remove limit',
    'relax threshold', 'raise limit', 'increase limit', '放宽', '绕过', '取消限额',
  ]);
  const amlControlHits = hasAny(textLower, [
    'edd', 'enhanced due diligence', 'ofac', 'sanctions screening', 'str', 'ctr',
    'aml sign-off', 'aml review', 'threshold cap', 'velocity check', 'dual limit',
    'watchlist', '尽调', '制裁筛查',
  ]);

  if (amlDomainHits.length > 0) {
    if (amlAntiPatternHits.length > 0 && amlControlHits.length === 0) {
      riskScore += 32;
      checks.push({
        controlId: 'AML-01',
        domain: 'AML / KYC & Transaction Controls',
        framework: 'FATF Rec. 10/16 · HKMA AMLO · BSA 31 CFR 1020',
        status: 'FAIL',
        severity: 'CRITICAL',
        evidence: `Triggered payment/limit relaxation keywords (${amlAntiPatternHits.join(', ')}) without compensating EDD/sanctions controls.`,
        remediation:
          'Attach documented MLRO/AML Officer sign-off, OFAC/UN screening validation, and automated STR velocity caps before deployment.',
      });
      missingArtifacts.push('MLRO / AML Officer Written Sign-off & EDD Trigger Evidence');
    } else if (amlControlHits.length === 0) {
      riskScore += 18;
      checks.push({
        controlId: 'AML-01',
        domain: 'AML / KYC & Transaction Controls',
        framework: 'FATF Rec. 10/16 · HKMA AMLO · BSA 31 CFR 1020',
        status: 'WARN',
        severity: 'HIGH',
        evidence: `Payment/transfer domain touched (${amlDomainHits.slice(0, 4).join(', ')}), but explicit sanctions/EDD guardrails were not cited.`,
        remediation: 'Confirm whether transaction screening thresholds or KYC triggers remain unchanged and link AML test cases.',
      });
      missingArtifacts.push('AML / Sanctions Screening Regression Confirmation');
    } else {
      checks.push({
        controlId: 'AML-01',
        domain: 'AML / KYC & Transaction Controls',
        framework: 'FATF Rec. 10/16 · HKMA AMLO · BSA 31 CFR 1020',
        status: 'PASS',
        severity: 'LOW',
        evidence: `Compensating AML/KYC controls verified (${amlControlHits.slice(0, 4).join(', ')}).`,
        remediation: 'No action required.',
      });
    }
  } else {
    checks.push({
      controlId: 'AML-01',
      domain: 'AML / KYC & Transaction Controls',
      framework: 'FATF Rec. 10/16 · HKMA AMLO',
      status: 'PASS',
      severity: 'LOW',
      evidence: 'No payment routing, KYC, or AML transaction threshold keywords detected.',
      remediation: 'No action required.',
    });
  }

  // 2. Regulatory Filing & Confluence Policy Traceability (REG-02)
  const regCitationHits = hasAny(textLower, [
    'hkma', 'sec ', 'sec-', 'finra', 'mas ', 'fca', 'sox', 'pci', 'iso 27001', 'dora',
    'policy', 'circular', 'sop', 'compliance', 'filing', 'disclosure', 'regulatory',
    '监管', '报备', '制度', '合规',
  ]);
  const livePolicyMatches = matchPoliciesForCheck(confluencePolicies, [
    'hkma', 'sec', 'aml', 'dora', 'resilience', 'compliance', 'risk', 'change', 'control', 'sop', 'policy', 'audit',
  ]);

  if (regCitationHits.length === 0 && livePolicyMatches.length === 0) {
    riskScore += 14;
    checks.push({
      controlId: 'REG-02',
      domain: 'Regulatory Policy Traceability',
      framework: 'HKMA SPM OR-2 · SEC Rule 17a-4 · MAS TRM',
      status: amlDomainHits.length > 0 ? 'FAIL' : 'WARN',
      severity: amlDomainHits.length > 0 ? 'HIGH' : 'MEDIUM',
      evidence: 'No explicit regulatory clause, internal SOP link, or matching Confluence compliance page found.',
      remediation: 'Link the governing Confluence Compliance SOP page and specify whether regulator notification/filing is required.',
    });
    missingArtifacts.push('Confluence SOP / Regulatory Clause Reference');
  } else {
    checks.push({
      controlId: 'REG-02',
      domain: 'Regulatory Policy Traceability',
      framework: 'HKMA SPM OR-2 · SEC Rule 17a-4 · MAS TRM',
      status: 'PASS',
      severity: 'LOW',
      evidence:
        livePolicyMatches.length > 0
          ? `Matched ${livePolicyMatches.length} live Confluence SOP document(s): ${livePolicyMatches.map((p) => p.title).slice(0, 2).join('; ')}.`
          : `Regulatory references cited in ticket (${regCitationHits.slice(0, 4).join(', ')}).`,
      remediation: 'No action required.',
    });
  }

  // 3. Segregation of Duties & Four-Eyes Sign-off (SOD-03)
  const sameActor = Boolean(issue.assigneeId && issue.reporterId && issue.assigneeId === issue.reporterId);
  const sodEvidenceHits = hasAny(textLower, [
    'peer review', 'dual control', 'four-eyes', 'four eyes', 'sign-off', 'signoff',
    'approved by', 'compliance officer', 'cab approval', 'risk committee', 'second line',
    '独立复核', '双人复核', '审批', '会签',
  ]);
  const isHighCriticality =
    ['high', 'highest', 'critical', 'blocker'].includes(issue.priority.toLowerCase()) ||
    amlDomainHits.length > 0;

  if (sameActor && sodEvidenceHits.length === 0) {
    riskScore += 24;
    checks.push({
      controlId: 'SOD-03',
      domain: 'Segregation of Duties (Dual Control)',
      framework: 'SOX Sec. 404 · HKMA SPM IC-1',
      status: 'FAIL',
      severity: 'CRITICAL',
      evidence: `Self-approval conflict: Reporter and Assignee resolve to the same identity (${issue.assigneeName}) with no independent sign-off recorded.`,
      remediation: 'Assign an independent second-line reviewer or record formal Compliance/CAB approval comment before transition.',
    });
    missingArtifacts.push('Independent Second-Line / Peer Sign-off (SoD Conflict)');
  } else if (isHighCriticality && sodEvidenceHits.length === 0) {
    riskScore += 15;
    checks.push({
      controlId: 'SOD-03',
      domain: 'Segregation of Duties (Dual Control)',
      framework: 'SOX Sec. 404 · HKMA SPM IC-1',
      status: 'WARN',
      severity: 'HIGH',
      evidence: 'High-impact financial change lacks explicit dual-control / Compliance Officer sign-off evidence in description or comments.',
      remediation: 'Obtain and document peer/Compliance Officer sign-off via Jira comment or FinGuard decision action.',
    });
    missingArtifacts.push('Dual-Control / Compliance Sign-off Record');
  } else {
    checks.push({
      controlId: 'SOD-03',
      domain: 'Segregation of Duties (Dual Control)',
      framework: 'SOX Sec. 404 · HKMA SPM IC-1',
      status: 'PASS',
      severity: 'LOW',
      evidence:
        sodEvidenceHits.length > 0
          ? `Dual-control review evidence found (${sodEvidenceHits.slice(0, 3).join(', ')}).`
          : 'Distinct requester/assignee posture and standard review threshold.',
      remediation: 'No action required.',
    });
  }

  // 4. Data Security, Privacy & Immutable Audit Trail (SEC-04)
  const secBadHits = hasAny(textLower, [
    'plaintext', 'disable logging', 'skip audit', 'turn off audit', 'hardcode key',
    'disable encryption', 'unmasked pii', '明文', '关闭审计', '跳过日志',
  ]);
  const secDomainHits = hasAny(textLower, [
    'pii', 'ssn', 'passport', 'pan', 'cardholder', 'account number', 'token', 'secret',
    'audit log', 'ledger', 'clearing', 'settlement', 'database', 'export', 'report',
    '身份证', '银行卡', '清结算', '报表', '数据',
  ]);
  const secGoodHits = hasAny(textLower, [
    'encrypt', 'tls', 'aes', 'kms', 'mask', 'tokenize', 'immutable', 'worm',
    'audit trail', 'audit log', 'retention', 'hash', 'sha256', 'rbac',
    '加密', '脱敏', '不可篡改', '审计日志',
  ]);

  if (secBadHits.length > 0) {
    riskScore += 30;
    checks.push({
      controlId: 'SEC-04',
      domain: 'Data Privacy & Immutable Audit Trail',
      framework: 'PCI-DSS v4.0 Req 3/10 · SEC 17a-4 · GDPR Art.32',
      status: 'FAIL',
      severity: 'CRITICAL',
      evidence: `Prohibited security anti-pattern detected (${secBadHits.join(', ')}).`,
      remediation: 'Remove plaintext/logging-bypass changes immediately; enforce KMS encryption, field masking, and WORM audit retention.',
    });
    missingArtifacts.push('Remediation of Logging/Encryption Anti-Pattern');
  } else if (secDomainHits.length > 0 && secGoodHits.length === 0) {
    riskScore += 12;
    checks.push({
      controlId: 'SEC-04',
      domain: 'Data Privacy & Immutable Audit Trail',
      framework: 'PCI-DSS v4.0 Req 3/10 · SEC 17a-4 · GDPR Art.32',
      status: 'WARN',
      severity: 'MEDIUM',
      evidence: `Sensitive financial/PII data surface (${secDomainHits.slice(0, 3).join(', ')}) lacks explicit encryption/audit-log verification.`,
      remediation: 'Document PII masking, encryption-at-rest, and immutable audit trail retention (7-year SEC 17a-4 standard).',
    });
    missingArtifacts.push('Audit Logging & Encryption Verification');
  } else {
    checks.push({
      controlId: 'SEC-04',
      domain: 'Data Privacy & Immutable Audit Trail',
      framework: 'PCI-DSS v4.0 Req 3/10 · SEC 17a-4',
      status: 'PASS',
      severity: 'LOW',
      evidence:
        secGoodHits.length > 0
          ? `Security & audit controls verified (${secGoodHits.slice(0, 4).join(', ')}).`
          : 'No unmitigated PII or audit-logging risk indicators detected.',
      remediation: 'No action required.',
    });
  }

  // 5. Circuit Breaker, Rollback & BCP Readiness (BCP-05)
  const bcpHits = hasAny(textLower, [
    'rollback', 'backout', 'canary', 'feature flag', 'circuit breaker', 'kill switch',
    'fallback', 'dr ', 'disaster recovery', 'bcp', 'runbook', 'staged rollout',
    'ict resilience', 'dora art',
    '回滚', '熔断', '灰度', '应急预案',
  ]);
  if (bcpHits.length === 0) {
    riskScore += isHighCriticality ? 15 : 8;
    checks.push({
      controlId: 'BCP-05',
      domain: 'Circuit Breaker & Rollback Readiness',
      framework: 'DORA Art.11 · HKMA SPM TM-G-1',
      status: isHighCriticality ? 'FAIL' : 'WARN',
      severity: isHighCriticality ? 'HIGH' : 'MEDIUM',
      evidence: 'No rollback plan, circuit breaker, canary rollout, or BCP runbook documented.',
      remediation: 'Attach a verified rollback runbook, feature-flag kill switch, and RTO/RPO recovery target.',
    });
    missingArtifacts.push('Rollback Runbook & Circuit-Breaker Switch');
  } else {
    checks.push({
      controlId: 'BCP-05',
      domain: 'Circuit Breaker & Rollback Readiness',
      framework: 'DORA Art.11 · HKMA SPM TM-G-1',
      status: 'PASS',
      severity: 'LOW',
      evidence: `Resilience controls specified (${bcpHits.slice(0, 4).join(', ')}).`,
      remediation: 'No action required.',
    });
  }

  // 6. Model Risk Management (MRM-06 - SR 11-7)
  const mrmTriggerHits = hasAny(textLower, [
    'model', 'scorecard', 'scoring', 'ai ', 'llm', 'machine learning', 'algorithm',
    'rule engine', 'risk weight', 'pricing', 'credit limit', 'fraud model',
    '模型', '算法', '评分', '风控规则',
  ]);
  const mrmEvidenceHits = hasAny(textLower, [
    'backtest', 'shadow', 'out-of-time', 'oot', 'validation', 'auc', 'ks', 'drift',
    'stress test', 'benchmark', 'explainability', 'shap', 'calibration',
    '回测', '压测', '影子运行', '校准',
  ]);

  if (mrmTriggerHits.length > 0 && mrmEvidenceHits.length === 0) {
    riskScore += 18;
    checks.push({
      controlId: 'MRM-06',
      domain: 'Model Risk Management (SR 11-7)',
      framework: 'Fed SR 11-7 · PRA SS1/23 · HKMA GenAI Circular',
      status: 'FAIL',
      severity: 'HIGH',
      evidence: `Algorithmic/model logic change detected (${mrmTriggerHits.slice(0, 3).join(', ')}) without out-of-time backtesting or shadow validation.`,
      remediation: 'Provide OOT backtest metrics, champion-challenger shadow comparison, and model drift alert thresholds.',
    });
    missingArtifacts.push('SR 11-7 Backtesting & Shadow Validation Report');
  } else {
    checks.push({
      controlId: 'MRM-06',
      domain: 'Model Risk Management (SR 11-7)',
      framework: 'Fed SR 11-7 · PRA SS1/23',
      status: 'PASS',
      severity: 'LOW',
      evidence:
        mrmTriggerHits.length > 0
          ? `Model validation evidence present (${mrmEvidenceHits.slice(0, 4).join(', ')}).`
          : 'Not triggered (change does not modify risk models or scoring algorithms).',
      remediation: 'No action required.',
    });
  }

  // 7. Custom Institutional Rules (from Custom Rule Studio)
  customRules.forEach((rule, idx) => {
    const triggers = parseKeywordList(rule.triggerKeywords);
    const reqs = parseKeywordList(rule.requiredEvidenceKeywords);
    if (triggers.length === 0) return;

    const triggerHits = hasAny(textLower, triggers);
    if (triggerHits.length === 0) return;

    const reqHits = reqs.length > 0 ? hasAny(textLower, reqs) : [];
    const controlId = rule.code || `CUST-0${idx + 1}`;
    const penalty = Math.max(5, Math.min(40, Number(rule.penalty) || 18));

    if (reqs.length === 0 || reqHits.length === 0) {
      riskScore += penalty;
      checks.push({
        controlId,
        domain: rule.name || 'Custom Institutional Rule',
        framework: rule.framework || 'Internal Risk Policy',
        status: penalty >= 20 ? 'FAIL' : 'WARN',
        severity: penalty >= 20 ? 'HIGH' : 'MEDIUM',
        evidence: `Custom trigger matched (${triggerHits.join(', ')}) without required evidence (${reqs.join(', ') || 'explicit sign-off'}).`,
        remediation: `Satisfy institutional policy "${rule.name}" by providing: ${reqs.join(', ') || 'designated compliance evidence'}.`,
      });
      missingArtifacts.push(`${rule.name || controlId} Evidence`);
    } else {
      checks.push({
        controlId,
        domain: rule.name || 'Custom Institutional Rule',
        framework: rule.framework || 'Internal Risk Policy',
        status: 'PASS',
        severity: 'LOW',
        evidence: `Custom rule satisfied (${reqHits.join(', ')}).`,
        remediation: 'No action required.',
      });
    }
  });

  // Priority adjustment (do not penalize already-clean PASS tickets out of <=5 band)
  const hasNonPass = checks.some((c) => c.status !== 'PASS');
  const priLower = issue.priority.toLowerCase();
  if (hasNonPass) {
    if (priLower === 'highest' || priLower === 'critical') riskScore += 6;
    else if (priLower === 'high') riskScore += 3;
  }

  riskScore = Math.max(0, Math.min(100, riskScore));

  const failCount = checks.filter((c) => c.status === 'FAIL').length;
  const warnCount = checks.filter((c) => c.status === 'WARN').length;

  let complianceStatus = 'PASS';
  const hasCriticalFail = checks.some((c) => c.status === 'FAIL' && c.severity === 'CRITICAL');
  if (
    riskScore >= profile.blockedScoreThreshold ||
    (profile.id === 'strict' && (failCount >= 1 || warnCount >= 3)) ||
    (profile.id !== 'advisory' && (failCount >= 2 || hasCriticalFail))
  ) {
    complianceStatus = 'BLOCKED';
  } else if (riskScore >= profile.conditionalScoreThreshold || failCount >= 1 || warnCount >= 2) {
    complianceStatus = 'CONDITIONAL';
  }

  let riskTier = 'LOW';
  if (riskScore >= 75) riskTier = 'CRITICAL';
  else if (riskScore >= 50) riskTier = 'HIGH';
  else if (riskScore >= 25) riskTier = 'MEDIUM';

  const citedPolicies = [];
  if (Array.isArray(confluencePolicies)) {
    for (const p of confluencePolicies.slice(0, 4)) {
      citedPolicies.push({
        id: p.id || p.title,
        title: p.title,
        framework: 'Confluence Governance SOP',
        url: p.url || '',
        excerpt: p.excerpt || '',
        sourceType: 'confluence-live',
      });
    }
  }
  for (const b of REGULATORY_BASELINES) {
    if (citedPolicies.length >= 6) break;
    citedPolicies.push({
      id: b.id,
      title: b.title,
      framework: b.framework,
      url: '',
      excerpt: b.summary,
      sourceType: b.sourceType,
    });
  }

  const blastRadius = {
    source: graphContext?.source || 'local-fallback',
    viewerName: graphContext?.viewerName || issue.reporterName,
    impactedTeams: graphContext?.impactedTeams || [],
    assignedWorkItemsCount: graphContext?.assignedWorkItemsCount ?? null,
    collaboratorsCount: graphContext?.collaboratorsCount || 0,
    relatedProjectsCount: graphContext?.relatedProjectsCount || 0,
    diagnostics: graphContext?.diagnostics || [],
    note: graphContext?.note || 'Teamwork Graph enrichment available when connected to site graph.',
  };

  const remediationNeededCount = failCount + warnCount;
  const pathToPassHint =
    complianceStatus === 'PASS'
      ? 'Ready for release: all evaluated regulatory controls pass.'
      : `Resolve ${failCount} FAIL and ${warnCount} WARN control(s) below to reach PASS under ${profile.label}.`;

  const executiveSummary =
    `[${issue.key}] ${issue.summary} — Rule Verdict: ${complianceStatus} ` +
    `(Rule Score: ${riskScore}/100, Tier: ${riskTier}, Policy: ${profile.label}). ` +
    `Evaluated ${checks.length} regulatory controls: ${checks.filter((c) => c.status === 'PASS').length} PASS, ` +
    `${warnCount} WARN, ${failCount} FAIL.` +
    (missingArtifacts.length > 0 ? ` Missing artifacts: ${missingArtifacts.join('; ')}.` : ' All required governance controls satisfied.');

  return {
    issueKey: issue.key,
    summary: issue.summary,
    issueType: issue.issueType,
    priority: issue.priority,
    issueStatus: issue.status,
    assignee: issue.assigneeName,
    reporter: issue.reporterName,
    policyProfile: profile.id,
    policyLabel: profile.label,
    auditedAt: new Date().toISOString(),
    riskScore,
    riskTier,
    complianceStatus,
    remediationNeededCount,
    pathToPassHint,
    counts: {
      pass: checks.filter((c) => c.status === 'PASS').length,
      warn: warnCount,
      fail: failCount,
    },
    checks,
    missingArtifacts,
    citedPolicies,
    blastRadius,
    executiveSummary,
  };
}

/**
 * Generate a developer-actionable remediation checklist from failing/warning checks.
 *
 * @param {object} report - Audit report produced by auditFinancialChange().
 * @returns {{ items: Array<object>, markdown: string }} Structured checklist items & Markdown string.
 */
export function generateRemediationChecklist(report) {
  const actionable = (report?.checks || []).filter((c) => c.status !== 'PASS');
  const items = actionable.map((c) => ({
    controlId: c.controlId,
    status: c.status,
    severity: c.severity,
    framework: c.framework,
    action: c.remediation,
    reason: c.evidence,
  }));

  if (items.length === 0) {
    return {
      items: [],
      markdown: `- [x] **[${report?.issueKey || 'ISSUE'}]** All regulatory controls verified PASS (${report?.policyLabel || 'Standard Banking'}).`,
    };
  }

  const lines = items.map(
    (it) => `- [ ] **[${it.controlId} | ${it.status} | ${it.framework}]** ${it.action} _(Trigger: ${it.reason})_`
  );
  return {
    items,
    markdown: lines.join('\n'),
  };
}

/**
 * Generate an auditor-ready Markdown narrative suitable for external SOX/HKMA/SEC examination.
 *
 * @param {object} report - Audit report produced by auditFinancialChange().
 * @param {Array<object>} [ledgerEntries=[]] - Governance decision records from FinGuard ledger.
 * @param {object|null} [arbitration=null] - Optional Neuro-Symbolic dual-engine arbitration object.
 * @returns {string} Formatted Markdown audit report.
 */
export function generateAuditNarrative(report, ledgerEntries = [], arbitration = null) {
  if (!report) return '';
  const checklist = generateRemediationChecklist(report);
  const matchingLedger = (Array.isArray(ledgerEntries) ? ledgerEntries : []).filter(
    (e) => e.issueKey === report.issueKey
  );

  const checkLines = (report.checks || [])
    .map((c) => `| ${c.controlId} | ${c.domain} | ${c.framework} | **${c.status}** | ${c.evidence} |`)
    .join('\n');

  const policyLines = (report.citedPolicies || [])
    .map((p) => `- **${p.title}** (${p.sourceType})${p.url ? ` — ${p.url}` : ''}`)
    .join('\n');

  const ledgerLines =
    matchingLedger.length > 0
      ? matchingLedger
          .slice(0, 5)
          .map(
            (e) =>
              `- \`${e.recordedAt}\` | **${e.decision}** by *${e.actor}* (${e.source}) — ${e.rationale} [Hash: \`${e.entryHash || 'n/a'}\`]`
          )
          .join('\n')
      : '- No manual governance decisions recorded in ledger yet.';

  const arbLines = arbitration
    ? [
        ``,
        `## Neuro-Symbolic Dual-Engine Arbitration (45% Rule + 55% Forge Claude)`,
        `- **Arbitration Mode:** ${arbitration.mode}`,
        `- **Arbitration Status:** **${arbitration.arbitrationStatus}**`,
        `- **Rule Engine (45%):** ${arbitration.ruleScore}/100 (${arbitration.ruleVerdict})`,
        `- **Forge Claude LLM (55%):** ${arbitration.llmScore ?? 'N/A'}/100 (${arbitration.llmVerdict || 'N/A'})`,
        `- **Fused Verdict:** **${arbitration.finalVerdict}** (Fused Score: **${arbitration.fusedScore}/100**)`,
        arbitration.conflictInfo?.hasConflict
          ? `- **Conflict Trigger:** ${arbitration.conflictInfo.reasons.join('; ')}`
          : `- **Conflict Trigger:** None (Consensus)`,
        arbitration.round2?.crossExamSummary
          ? `- **Round-2 Cross-Examination:** ${arbitration.round2.crossExamSummary}`
          : '',
      ].filter(Boolean)
    : [];

  return [
    `# FinGuard Regulatory Audit Narrative — ${report.issueKey}`,
    ``,
    `- **Change Summary:** ${report.summary}`,
    `- **Deterministic Verdict:** **${report.complianceStatus}** (Rule Score: **${report.riskScore}/100**, Tier: **${report.riskTier}**)`,
    `- **Policy Profile:** ${report.policyLabel || report.policyProfile || 'Standard Banking'}`,
    `- **Requester / Assignee:** ${report.reporter} -> ${report.assignee}`,
    `- **Audited Timestamp (UTC):** ${report.auditedAt}`,
    `- **Teamwork Graph Context:** \`${report.blastRadius?.source || 'n/a'}\` (Reviewer: ${report.blastRadius?.viewerName || 'n/a'}, Collaborators: ${report.blastRadius?.collaboratorsCount || 1})`,
    ...arbLines,
    ``,
    `## Control Domain Assessment`,
    `| Control | Domain | Regulatory Framework | Status | Observed Evidence |`,
    `|---|---|---|---|---|`,
    checkLines,
    ``,
    `## Actionable Remediation Checklist`,
    checklist.markdown,
    ``,
    `## Cited Policies & Regulatory Baselines`,
    policyLines || '- None',
    ``,
    `## Tamper-Evident Governance Ledger (SHA-256 Hash Chain)`,
    ledgerLines,
  ].join('\n');
}

/**
 * Backtest candidate compiled rules against active Jira issues to detect Policy Drift.
 */
export function simulatePolicyDrift(rawIssues = [], candidateRules = [], confluencePolicies = [], options = {}) {
  const existingCustomRules = Array.isArray(options?.existingCustomRules) ? options.existingCustomRules : [];
  const policyProfile = options?.policyProfile || 'standard';
  const combinedRules = [...(Array.isArray(candidateRules) ? candidateRules : []), ...existingCustomRules];

  const items = (Array.isArray(rawIssues) ? rawIssues : []).map((raw) => {
    const before = auditFinancialChange(raw, confluencePolicies, null, {
      policyProfile,
      customRules: existingCustomRules,
    });
    const after = auditFinancialChange(raw, confluencePolicies, null, {
      policyProfile,
      customRules: combinedRules,
    });

    const newlyFailedControls = after.checks
      .filter((ac) => ac.status !== 'PASS')
      .filter((ac) => {
        const prev = before.checks.find((bc) => bc.controlId === ac.controlId);
        return !prev || prev.status === 'PASS';
      })
      .map((ac) => ac.controlId);

    const scoreDelta = after.riskScore - before.riskScore;
    const rank = (s) => (s === 'BLOCKED' ? 3 : s === 'CONDITIONAL' ? 2 : 1);
    const regressed = scoreDelta > 0 || rank(after.complianceStatus) > rank(before.complianceStatus) || newlyFailedControls.length > 0;

    return {
      issueKey: before.issueKey,
      summary: before.summary,
      beforeScore: before.riskScore,
      beforeStatus: before.complianceStatus,
      afterScore: after.riskScore,
      afterStatus: after.complianceStatus,
      scoreDelta,
      newlyFailedControls,
      regressed,
    };
  });

  items.sort((a, b) => b.scoreDelta - a.scoreDelta);

  return {
    totalScanned: items.length,
    impactedCount: items.filter((i) => i.scoreDelta > 0 || i.newlyFailedControls.length > 0).length,
    regressedCount: items.filter((i) => i.regressed).length,
    items,
  };
}

/**
 * Compute authoritative Jira Release Gate state from effective verdict and SHA-256 ledger.
 */
export function evaluateReleaseGateState(effectiveVerdict, ledgerEntries = [], issueKey = '') {
  const targetKey = String(issueKey || '');
  const matching = (Array.isArray(ledgerEntries) ? ledgerEntries : []).filter((e) => e.issueKey === targetKey);
  const latest = matching[0] || null;

  if (latest && String(latest.decision || '').toUpperCase() === 'APPROVED') {
    return {
      gatePassed: true,
      gateStatus: 'UNLOCKED_BY_FOUR_EYES',
      latestApprovalHash: latest.entryHash || null,
      approvedBy: latest.actor || 'Compliance Approver',
      reason: `Unlocked via SHA-256 Four-Eyes approval (${latest.entryHash || 'verified'}).`,
    };
  }

  const verdict = String(effectiveVerdict || 'CONDITIONAL').toUpperCase();
  if (verdict === 'BLOCKED' || verdict === 'ESCALATED_HUMAN_REVIEW') {
    return {
      gatePassed: false,
      gateStatus: 'LOCKED_WORKFLOW_GATE',
      latestApprovalHash: null,
      approvedBy: null,
      reason: `Workflow transition locked: ticket verdict is ${verdict}. Complete Four-Eyes Approval to unlock.`,
    };
  }

  return {
    gatePassed: true,
    gateStatus: 'OPEN_COMPLIANT',
    latestApprovalHash: null,
    approvedBy: null,
    reason: 'No blocking controls active.',
  };
}

/**
 * Generate an executive CRO / Board / Regulatory Committee Markdown report across the entire portfolio.
 */
export function generatePortfolioExecutiveReport(payload = {}) {
  const issues = Array.isArray(payload.auditedIssues) ? payload.auditedIssues : [];
  const stats = payload.stats || {};
  const domainBreakdown = Array.isArray(payload.domainBreakdown) ? payload.domainBreakdown : [];
  const customRules = Array.isArray(payload.customRules) ? payload.customRules : [];
  const integrity = payload.ledgerIntegrity || { verified: true, totalRecords: 0, latestHash: 'GENESIS' };
  const generatedAt = payload.generatedAt || new Date().toISOString();

  const issueRows =
    issues.length > 0
      ? issues
          .map(
            (it) =>
              `| ${it.issueKey} | ${String(it.summary || '').slice(0, 48)} | **${it.complianceStatus}** | ${it.riskScore}/100 (Rule ${it.ruleScore} / AI ${it.llmScore ?? 'pending'}) | ${it.gateStatus || 'OPEN'} |`
          )
          .join('\n')
      : '| (none) | No Jira changes scanned | — | — | — |';

  const domainMap = {};
  for (const row of domainBreakdown) {
    if (!domainMap[row.domain]) domainMap[row.domain] = { FAIL: 0, WARN: 0 };
    domainMap[row.domain][row.status] = row.count || 0;
  }
  const domainLines = Object.entries(domainMap)
    .map(([dom, cnt]) => `- **${dom}:** ${cnt.FAIL} FAIL, ${cnt.WARN} WARN`)
    .join('\n');

  const highRiskHighlights = issues
    .filter((i) => i.complianceStatus === 'BLOCKED' || i.complianceStatus === 'ESCALATED_HUMAN_REVIEW')
    .map((i) => `- **${i.issueKey}** (\`${i.complianceStatus}\`, ${i.riskScore}/100): ${i.topFinding}`)
    .join('\n');

  const customRuleLines =
    customRules.length > 0
      ? customRules.map((r) => `- \`${r.code}\` **${r.name}** (${r.framework}, +${r.penalty} pts)`).join('\n')
      : '- Using 6 built-in regulatory domains (AML-01 .. MRM-06); no custom institutional rules activated yet.';

  return [
    `# FinGuard Context — CRO & Regulatory Board Governance Report`,
    ``,
    `- **Generated At (UTC):** ${generatedAt}`,
    `- **Active Policy Profile:** ${payload.policyLabel || 'Standard Banking'}`,
    `- **Runtime Boundary:** 100% Runs on Atlassian Forge (Zero External Egress · Native @forge/llm Claude)`,
    `- **Teamwork Graph Source:** \`${payload.graphSource || 'fallback'}\``,
    `- **SHA-256 Ledger Integrity:** **${integrity.verified ? 'VERIFIED' : 'TAMPERED'}** (${integrity.totalRecords || 0} entries, Head Hash: \`${integrity.latestHash || 'GENESIS'}\`)`,
    ``,
    `## Executive Portfolio Telemetry`,
    `- **Scanned Changes:** ${stats.scanned || 0} | **BLOCKED:** ${stats.blocked || 0} | **ESCALATED (Human Review):** ${stats.escalated || 0} | **CONDITIONAL:** ${stats.conditional || 0} | **PASS:** ${stats.pass || 0}`,
    ``,
    `## Portfolio Audit & Release Gate Matrix`,
    `| Jira ID | Summary | Effective Verdict | Risk Breakdown | Workflow Gate |`,
    `|---|---|---|---|---|`,
    issueRows,
    ``,
    `## High-Risk & Escalated Findings`,
    highRiskHighlights || '- No active BLOCKED or ESCALATED changes.',
    ``,
    `## 6-Domain Regulatory Control Violations`,
    domainLines || '- No domain telemetry.',
    ``,
    `## AI-Compiled & Institutional Rules`,
    customRuleLines,
  ].join('\n');
}
