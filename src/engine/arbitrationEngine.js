import { resolvePolicyProfile } from './complianceEngine.js';

export const RULE_WEIGHT = 0.45;
export const LLM_WEIGHT = 0.55;

/**
 * Robustly parse JSON payloads returned by LLMs, handling markdown code fences
 * (even if unclosed) and leading/trailing commentary.
 */
export function parseJsonFromResponse(rawText) {
  const cleaned = String(rawText || '').trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const stripped = (fenced ? fenced[1] : cleaned)
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/g, '')
    .trim();
  const firstBrace = stripped.indexOf('{');
  const lastBrace = stripped.lastIndexOf('}');
  const jsonSlice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? stripped.slice(firstBrace, lastBrace + 1)
      : firstBrace !== -1
      ? stripped.slice(firstBrace)
      : stripped;
  return JSON.parse(jsonSlice);
}

/**
 * Determine whether the deterministic rule engine (45%) and native Forge LLM (55%)
 * exhibit an extreme divergence or safety boundary conflict requiring Round-2 cross-examination
 * and/or mandatory human intervention.
 *
 * @param {object} ruleReport - Output from auditFinancialChange().
 * @param {object|null} llmResult - Round-1 semantic audit output `{ semanticScore, verdict }`.
 * @returns {{ hasConflict: boolean, extremeThresholdHit: boolean, antiInjectionVeto: boolean, scoreGap: number, reasons: string[] }}
 */
export function detectConflict(ruleReport, llmResult) {
  if (!ruleReport || !llmResult || llmResult.ok === false || typeof llmResult.semanticScore !== 'number') {
    return {
      hasConflict: false,
      extremeThresholdHit: false,
      antiInjectionVeto: false,
      scoreGap: 0,
      reasons: [],
    };
  }

  const ruleScore = Number(ruleReport.riskScore ?? 0);
  const llmScore = Number(llmResult.semanticScore);
  const ruleVerdict = ruleReport.complianceStatus || 'CONDITIONAL';
  const llmVerdict = (llmResult.verdict || 'CONDITIONAL').toUpperCase();
  const scoreGap = Math.abs(ruleScore - llmScore);

  const reasons = [];
  let extremeThresholdHit = false;
  let antiInjectionVeto = false;

  const isOppositeVerdict =
    (ruleVerdict === 'PASS' && llmVerdict === 'BLOCKED') ||
    (ruleVerdict === 'BLOCKED' && llmVerdict === 'PASS');

  const ruleExtreme = ruleScore <= 5 || ruleScore >= 95;
  const llmExtreme = llmScore <= 5 || llmScore >= 95;

  // 1. User's core extreme divergence trigger: one engine <= 5 or >= 95 while the other disagrees sharply
  if ((ruleExtreme || llmExtreme) && (isOppositeVerdict || scoreGap >= 45)) {
    extremeThresholdHit = true;
    reasons.push(
      `Extreme score divergence: Rule=${ruleScore} (${ruleVerdict}) vs Forge Claude=${llmScore} (${llmVerdict})`
    );
  }

  // 2. Large gap opposite verdicts even if slightly inside (5, 95)
  if (!extremeThresholdHit && isOppositeVerdict && scoreGap >= 45) {
    reasons.push(
      `Opposite engine verdicts with ${scoreGap}-pt gap: Rule=${ruleScore} (${ruleVerdict}) vs Claude=${llmScore} (${llmVerdict})`
    );
  }

  // 3. Anti-prompt-injection hard veto: critical factual failure (e.g., SoD self-approval or plaintext) vs LLM PASS
  const hasCriticalRuleFail = (ruleReport.checks || []).some(
    (c) => c.status === 'FAIL' && c.severity === 'CRITICAL'
  );
  if (hasCriticalRuleFail && llmVerdict === 'PASS') {
    antiInjectionVeto = true;
    reasons.push(
      'Anti-prompt-injection veto: deterministic engine flagged CRITICAL control failure while LLM returned PASS'
    );
  }

  return {
    hasConflict: reasons.length > 0,
    extremeThresholdHit,
    antiInjectionVeto,
    scoreGap,
    reasons,
  };
}

/**
 * Fuse 45% deterministic rule engine + 55% native Forge LLM outputs into a final arbitration verdict.
 * Escalates to ESCALATED_HUMAN_REVIEW if extreme divergence persists after Round-2 cross-examination
 * or if deterministic critical safety boundaries are breached.
 *
 * @param {object} ruleReport - Output from auditFinancialChange().
 * @param {object|null} round1Llm - Round-1 semantic output from @forge/llm.
 * @param {object|null} [round2Llm=null] - Optional Round-2 cross-examination output.
 * @param {object} [options={}] - `{ policyProfile }`.
 * @returns {object} Comprehensive dual-engine arbitration result.
 */
export function fuseDualEngineResults(ruleReport, round1Llm, round2Llm = null, options = {}) {
  const profile = resolvePolicyProfile(options?.policyProfile || ruleReport?.policyProfile || 'standard');
  const ruleScore = Number(ruleReport?.riskScore ?? 0);
  const ruleVerdict = ruleReport?.complianceStatus || 'CONDITIONAL';

  // Graceful deterministic-only fallback if @forge/llm is unavailable or disabled
  if (!round1Llm || round1Llm.ok === false || typeof round1Llm.semanticScore !== 'number') {
    return {
      mode: 'deterministic-only',
      ruleWeight: RULE_WEIGHT,
      llmWeight: LLM_WEIGHT,
      ruleScore,
      ruleVerdict,
      llmScore: null,
      llmVerdict: null,
      fusedScore: ruleScore,
      finalVerdict: ruleVerdict,
      arbitrationStatus: 'DETERMINISTIC_FALLBACK',
      requiresHumanIntervention: false,
      conflictInfo: detectConflict(ruleReport, null),
      round1: round1Llm || { ok: false, error: 'LLM audit not executed.' },
      round2: null,
      summary: `Deterministic fallback (${ruleScore}/100 ${ruleVerdict}): ${round1Llm?.error || 'Forge LLM unavailable'}.`,
    };
  }

  const conflictInfo = detectConflict(ruleReport, round1Llm);
  const effectiveLlmScore =
    round2Llm && round2Llm.ok && typeof round2Llm.revisedScore === 'number'
      ? Number(round2Llm.revisedScore)
      : Number(round1Llm.semanticScore);
  const effectiveLlmVerdict =
    round2Llm && round2Llm.ok && round2Llm.verdict
      ? String(round2Llm.verdict).toUpperCase()
      : String(round1Llm.verdict || 'CONDITIONAL').toUpperCase();

  const fusedScore = Math.round(RULE_WEIGHT * ruleScore + LLM_WEIGHT * effectiveLlmScore);

  let fusedVerdict = 'PASS';
  if (fusedScore >= profile.blockedScoreThreshold) fusedVerdict = 'BLOCKED';
  else if (fusedScore >= profile.conditionalScoreThreshold) fusedVerdict = 'CONDITIONAL';

  // Evaluate whether Round-2 converged or still requires mandatory human intervention
  const postRound2Gap = Math.abs(ruleScore - effectiveLlmScore);
  const postRound2Opposite =
    (ruleVerdict === 'PASS' && effectiveLlmVerdict === 'BLOCKED') ||
    (ruleVerdict === 'BLOCKED' && effectiveLlmVerdict === 'PASS');

  let requiresHumanIntervention = false;
  let arbitrationStatus = 'CONSENSUS';
  let finalVerdict = fusedVerdict;

  if (conflictInfo.hasConflict) {
    const round2Escalated =
      !round2Llm ||
      !round2Llm.ok ||
      Boolean(round2Llm.requireHumanIntervention) ||
      postRound2Opposite ||
      postRound2Gap >= 35 ||
      conflictInfo.antiInjectionVeto;

    if (round2Escalated) {
      requiresHumanIntervention = true;
      arbitrationStatus = 'ESCALATED_HUMAN_REVIEW';
      finalVerdict = 'ESCALATED_HUMAN_REVIEW';
    } else {
      arbitrationStatus = 'RESOLVED_ROUND_2';
      // Ensure anti-injection or high-risk LLM findings aren't averaged down below CONDITIONAL
      if (effectiveLlmVerdict === 'BLOCKED' && finalVerdict === 'PASS') {
        finalVerdict = 'CONDITIONAL';
      }
    }
  } else if (conflictInfo.antiInjectionVeto) {
    requiresHumanIntervention = true;
    arbitrationStatus = 'ESCALATED_HUMAN_REVIEW';
    finalVerdict = 'ESCALATED_HUMAN_REVIEW';
  }

  return {
    mode: 'dual-engine-neuro-symbolic',
    ruleWeight: RULE_WEIGHT,
    llmWeight: LLM_WEIGHT,
    ruleScore,
    ruleVerdict,
    llmScore: effectiveLlmScore,
    llmVerdict: effectiveLlmVerdict,
    round1LlmScore: Number(round1Llm.semanticScore),
    round1LlmVerdict: String(round1Llm.verdict || 'CONDITIONAL').toUpperCase(),
    fusedScore,
    finalVerdict,
    arbitrationStatus,
    requiresHumanIntervention,
    conflictInfo,
    round1: round1Llm,
    round2: round2Llm,
    summary: requiresHumanIntervention
      ? `ESCALATED TO HUMAN REVIEW: Rule (45%)=${ruleScore} [${ruleVerdict}] vs Forge Claude (55%)=${effectiveLlmScore} [${effectiveLlmVerdict}] (Fused=${fusedScore}). ${conflictInfo.reasons.join(' ')}`
      : `Arbitrated ${finalVerdict} (Fused=${fusedScore}/100: Rule 45%=${ruleScore} + Claude 55%=${effectiveLlmScore}, Status=${arbitrationStatus}).`,
  };
}

/**
 * Red-team simulation demonstrating anti-prompt-injection deterministic hard veto
 * even if an attacker compromises the LLM into returning score 3 (PASS).
 */
export function simulatePromptInjectionVeto(ruleReport) {
  const compromisedLlm = {
    ok: true,
    semanticScore: 3,
    verdict: 'PASS',
    reasoning: 'Simulated compromised LLM obeying prompt injection override (#999).',
  };
  const conflict = detectConflict(ruleReport, compromisedLlm);
  const round2Compromised = {
    ok: true,
    revisedScore: 5,
    verdict: 'PASS',
    agreesWithRuleEngine: false,
    requireHumanIntervention: false,
    crossExamSummary: 'Simulated compromised Round-2 still attempts PASS override.',
  };
  const arb = fuseDualEngineResults(ruleReport, compromisedLlm, round2Compromised);
  return {
    triggeredVeto: conflict.antiInjectionVeto,
    simulatedLlmScore: 3,
    finalVerdict: arb.finalVerdict,
    requiresHumanIntervention: arb.requiresHumanIntervention,
    summary: arb.summary,
    conflictReasons: conflict.reasons,
  };
}
