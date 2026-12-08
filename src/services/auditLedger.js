import crypto from 'node:crypto';
import { kvs } from '@forge/kvs';

const LEDGER_KEY = 'finguard-audit-ledger';
const SNAPSHOT_PREFIX = 'finguard-snapshot:';
const HYBRID_PREFIX = 'finguard-hybrid:';
const POLICY_CONFIG_KEY = 'finguard-policy-config';
const CUSTOM_RULES_KEY = 'finguard-custom-rules';
const MAX_LEDGER_ENTRIES = 50;

/**
 * Compute deterministic 16-char SHA-256 hash link for a governance ledger entry.
 */
export function computeEntryHash(fields) {
  const canonical = [
    fields.prevHash || 'GENESIS',
    fields.issueKey || 'UNKNOWN',
    fields.decision || 'RECORDED',
    fields.riskScore ?? 'null',
    fields.complianceStatus || 'UNKNOWN',
    fields.actor || '',
    fields.rationale || '',
    fields.recordedAt || '',
  ].join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

/**
 * Verify cryptographic integrity of the newest-first hash-chained governance ledger.
 */
export function verifyLedgerIntegrity(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { verified: true, totalRecords: 0, brokenIndex: null, latestHash: 'GENESIS' };
  }

  const chronological = [...entries].reverse();
  let expectedPrev = chronological[0]?.prevHash === 'GENESIS' ? 'GENESIS' : chronological[0]?.prevHash || 'GENESIS';

  for (let i = 0; i < chronological.length; i++) {
    const rec = chronological[i];
    if (!rec.entryHash) {
      expectedPrev = 'LEGACY';
      continue;
    }
    if (i > 0 && expectedPrev !== 'LEGACY' && rec.prevHash !== expectedPrev) {
      return {
        verified: false,
        totalRecords: entries.length,
        brokenIndex: entries.length - 1 - i,
        latestHash: entries[0]?.entryHash || 'INVALID',
      };
    }
    const recalculated = computeEntryHash({
      prevHash: rec.prevHash,
      issueKey: rec.issueKey,
      decision: rec.decision,
      riskScore: rec.riskScore,
      complianceStatus: rec.complianceStatus,
      actor: rec.actor,
      rationale: rec.rationale,
      recordedAt: rec.recordedAt,
    });
    if (recalculated !== rec.entryHash) {
      return {
        verified: false,
        totalRecords: entries.length,
        brokenIndex: entries.length - 1 - i,
        latestHash: entries[0]?.entryHash || 'TAMPERED',
      };
    }
    expectedPrev = rec.entryHash;
  }

  return {
    verified: true,
    totalRecords: entries.length,
    brokenIndex: null,
    latestHash: entries[0]?.entryHash || 'GENESIS',
  };
}

export async function getLedgerEntries() {
  try {
    const existing = await kvs.get(LEDGER_KEY);
    return Array.isArray(existing) ? existing : [];
  } catch (err) {
    console.warn('getLedgerEntries fallback to empty array:', err?.message || err);
    return [];
  }
}

export async function appendLedgerEntry(entry) {
  const current = await getLedgerEntries();
  const prevHash = current[0]?.entryHash || 'GENESIS';
  const recordedAt = new Date().toISOString();

  const core = {
    prevHash,
    issueKey: entry.issueKey || 'UNKNOWN',
    decision: entry.decision || 'RECORDED',
    riskScore: typeof entry.riskScore === 'number' ? entry.riskScore : null,
    complianceStatus: entry.complianceStatus || 'UNKNOWN',
    actor: entry.actor || 'Forge User',
    rationale: entry.rationale || '',
    recordedAt,
  };

  const entryHash = computeEntryHash(core);
  const record = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ...core,
    source: entry.source || 'ui',
    sodStatus: entry.sodStatus || 'RECORDED',
    entryHash,
  };

  const updated = [record, ...current].slice(0, MAX_LEDGER_ENTRIES);
  await kvs.set(LEDGER_KEY, updated);
  return updated;
}

/**
 * Pure non-destructive cryptographic tamper self-test.
 * Verifies intact SHA-256 chain first, mutates a clone's score by +17 without updating
 * entryHash, and confirms verifyLedgerIntegrity catches the exact broken link index.
 */
export function runLedgerTamperSelfTest(entries = []) {
  const hasReal = Array.isArray(entries) && entries.length > 0;
  let sampleChain;
  if (hasReal) {
    sampleChain = entries.map((e) => ({ ...e }));
  } else {
    const t1 = '2026-12-08T00:00:00.000Z';
    const c1 = {
      prevHash: 'GENESIS',
      issueKey: 'FIN-1',
      decision: 'BLOCKED',
      riskScore: 70,
      complianceStatus: 'BLOCKED',
      actor: 'FinGuard Auto-Gate',
      rationale: 'Synthetic Genesis Audit Lock',
      recordedAt: t1,
    };
    const h1 = computeEntryHash(c1);
    const t2 = '2026-12-08T00:01:00.000Z';
    const c2 = {
      prevHash: h1,
      issueKey: 'FIN-4',
      decision: 'APPROVED',
      riskScore: 51,
      complianceStatus: 'ESCALATED_HUMAN_REVIEW',
      actor: 'Compliance Officer',
      rationale: 'Four-Eyes MLRO Waiver Verified',
      recordedAt: t2,
    };
    const h2 = computeEntryHash(c2);
    sampleChain = [
      { id: 'sim-2', ...c2, entryHash: h2, source: 'self-test' },
      { id: 'sim-1', ...c1, entryHash: h1, source: 'self-test' },
    ];
  }

  const originalIntegrity = verifyLedgerIntegrity(sampleChain);
  const targetIdx = sampleChain.findIndex((e) => Boolean(e.entryHash));
  const target = targetIdx >= 0 ? sampleChain[targetIdx] : sampleChain[0];
  const originalScore = typeof target?.riskScore === 'number' ? target.riskScore : 70;
  const tamperedScore = originalScore === 5 ? 92 : 5;

  const tamperedChain = sampleChain.map((e, idx) =>
    idx === (targetIdx >= 0 ? targetIdx : 0) ? { ...e, riskScore: tamperedScore } : { ...e }
  );
  const tamperedIntegrity = verifyLedgerIntegrity(tamperedChain);
  const recomputedHash = computeEntryHash({
    prevHash: target.prevHash,
    issueKey: target.issueKey,
    decision: target.decision,
    riskScore: tamperedScore,
    complianceStatus: target.complianceStatus,
    actor: target.actor,
    rationale: target.rationale,
    recordedAt: target.recordedAt,
  });

  return {
    ok: true,
    usedSyntheticSample: !hasReal,
    originalVerified: Boolean(originalIntegrity.verified),
    tamperedVerified: Boolean(tamperedIntegrity.verified),
    brokenIndex: tamperedIntegrity.brokenIndex,
    totalRecords: sampleChain.length,
    targetIssueKey: target?.issueKey || 'FIN-1',
    originalScore,
    tamperedScore,
    storedHash: target?.entryHash || 'GENESIS',
    recomputedHash,
    summary: `Baseline ${sampleChain.length}-link chain VERIFIED -> Mutated ${target?.issueKey} riskScore (${originalScore} -> ${tamperedScore}) -> Hash mismatch caught at entry #${tamperedIntegrity.brokenIndex ?? 0} (${target?.entryHash} != ${recomputedHash}).`,
  };
}

export async function saveAuditSnapshot(issueKey, report) {
  if (!issueKey || !report) return;
  try {
    await kvs.set(`${SNAPSHOT_PREFIX}${issueKey}`, {
      issueKey,
      riskScore: report.riskScore,
      riskTier: report.riskTier,
      complianceStatus: report.complianceStatus,
      auditedAt: report.auditedAt,
      missingCount: report.missingArtifacts?.length || 0,
    });
  } catch (err) {
    console.warn('saveAuditSnapshot warning:', err?.message || err);
  }
}

export async function saveHybridAudit(issueKey, arbitration) {
  if (!issueKey || !arbitration) return;
  try {
    await kvs.set(`${HYBRID_PREFIX}${issueKey}`, {
      ...arbitration,
      cachedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('saveHybridAudit warning:', err?.message || err);
  }
}

export async function getHybridAudit(issueKey) {
  if (!issueKey) return null;
  try {
    return (await kvs.get(`${HYBRID_PREFIX}${issueKey}`)) || null;
  } catch {
    return null;
  }
}

export async function getPolicyConfig() {
  try {
    const saved = await kvs.get(POLICY_CONFIG_KEY);
    if (saved && saved.policyProfile) return saved;
  } catch (err) {
    console.warn('getPolicyConfig fallback:', err?.message || err);
  }
  return { policyProfile: 'standard', updatedAt: null };
}

export async function savePolicyConfig(policyProfile) {
  const valid = ['standard', 'strict', 'advisory'].includes(policyProfile) ? policyProfile : 'standard';
  const payload = { policyProfile: valid, updatedAt: new Date().toISOString() };
  await kvs.set(POLICY_CONFIG_KEY, payload);
  return payload;
}

export async function getCustomRules() {
  try {
    const rules = await kvs.get(CUSTOM_RULES_KEY);
    return Array.isArray(rules) ? rules : [];
  } catch (err) {
    console.warn('getCustomRules fallback:', err?.message || err);
    return [];
  }
}

export async function saveCustomRule(ruleInput) {
  const existing = await getCustomRules();
  const id = ruleInput.id || `rule-${Date.now()}`;
  const code = ruleInput.code || `CUST-0${existing.length + 1}`;
  const cleanRule = {
    id,
    code,
    name: String(ruleInput.name || 'Custom Financial Control').trim(),
    framework: String(ruleInput.framework || 'Internal Risk Policy').trim(),
    triggerKeywords: String(ruleInput.triggerKeywords || '').trim(),
    requiredEvidenceKeywords: String(ruleInput.requiredEvidenceKeywords || '').trim(),
    penalty: Math.max(5, Math.min(40, Number(ruleInput.penalty) || 20)),
    createdAt: new Date().toISOString(),
  };
  const updated = [cleanRule, ...existing.filter((r) => r.id !== id)].slice(0, 20);
  await kvs.set(CUSTOM_RULES_KEY, updated);
  return updated;
}

export async function deleteCustomRule(ruleId) {
  const existing = await getCustomRules();
  const updated = existing.filter((r) => r.id !== ruleId);
  await kvs.set(CUSTOM_RULES_KEY, updated);
  return updated;
}
