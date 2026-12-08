import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Code,
  CodeBlock,
  DynamicTable,
  Heading,
  Icon,
  Inline,
  Label,
  Link,
  Lozenge,
  ProgressBar,
  ProgressTracker,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function statusAppearance(status) {
  if (status === 'PASS' || status === 'APPROVED') return 'success';
  if (status === 'BLOCKED' || status === 'FAIL' || status === 'ESCALATED_HUMAN_REVIEW') return 'removed';
  if (status === 'CONDITIONAL' || status === 'WARN') return 'moved';
  return 'default';
}

function getHeaderCardStyle(verdict) {
  const topColor =
    verdict === 'PASS'
      ? 'color.border.success'
      : verdict === 'BLOCKED' || verdict === 'ESCALATED_HUMAN_REVIEW'
      ? 'color.border.danger'
      : 'color.border.warning';
  return xcss({
    backgroundColor: 'elevation.surface.raised',
    padding: 'space.200',
    borderRadius: 'radius.large',
    boxShadow: 'elevation.shadow.raised',
    borderStyle: 'solid',
    borderWidth: 'border.width',
    borderColor: 'color.border',
    borderTopWidth: 'border.width.selected',
    borderTopColor: topColor,
  });
}

const ruleEngineArenaCardStyle = xcss({
  backgroundColor: 'color.background.information',
  padding: 'space.150',
  borderRadius: 'radius.large',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border.information',
  flexGrow: 1,
  minWidth: '185px',
});

const claudeArenaCardStyle = xcss({
  backgroundColor: 'color.background.discovery',
  padding: 'space.150',
  borderRadius: 'radius.large',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border.discovery',
  flexGrow: 1,
  minWidth: '185px',
});

const consoleCardStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  borderRadius: 'radius.large',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

const raisedBoxStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.150',
  borderRadius: 'radius.large',
  boxShadow: 'elevation.shadow.raised',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

const IssuePanelApp = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hybridBusy, setHybridBusy] = useState(false);
  const [rationale, setRationale] = useState('');
  const [draftEvidence, setDraftEvidence] = useState('');
  const [simResult, setSimResult] = useState(null);
  const [redTeamResult, setRedTeamResult] = useState(null);
  const [banner, setBanner] = useState(null);

  const loadAudit = async () => {
    setLoading(true);
    setBanner(null);
    try {
      const res = await invoke('auditCurrentIssue', {});
      setReport(res);
    } catch (err) {
      setBanner({ type: 'error', title: 'Audit failed', text: String(err?.message || err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit();
  }, []);

  const handleHybridAudit = async () => {
    setHybridBusy(true);
    setBanner(null);
    try {
      const res = await invoke('runHybridAudit', {});
      if (res?.report) setReport(res.report);
      const arb = res?.arbitration;
      if (arb) {
        setBanner({
          type: arb.requiresHumanIntervention ? 'error' : arb.mode === 'deterministic-only' ? 'warning' : 'success',
          title: arb.requiresHumanIntervention
            ? 'ESCALATED TO HUMAN REVIEW (Extreme Conflict Detected)'
            : `Dual-Engine Arbitration Complete (${arb.finalVerdict})`,
          text: arb.summary,
        });
      }
    } catch (err) {
      setBanner({ type: 'error', title: 'Hybrid Audit Error', text: String(err?.message || err) });
    } finally {
      setHybridBusy(false);
    }
  };

  const handleSimulate = async (overrideEvidence = null) => {
    const textToTest = typeof overrideEvidence === 'string' ? overrideEvidence : draftEvidence;
    if (typeof overrideEvidence === 'string') setDraftEvidence(overrideEvidence);
    setBusy(true);
    try {
      const res = await invoke('simulateRemediation', { draftEvidence: textToTest });
      setSimResult(res);
    } catch (err) {
      setSimResult({ ok: false, error: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  };

  const handleSimulatePromptInjection = async () => {
    setBusy(true);
    try {
      const res = await invoke('simulatePromptInjection', {});
      setRedTeamResult(res);
    } catch (err) {
      setRedTeamResult({ ok: false, error: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  };

  const handleComment = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await invoke('writeAuditComment', { note: rationale });
      if (res?.report) setReport(res.report);
      if (res?.ok) {
        setBanner({ type: 'success', title: 'Audit Stamp Posted', text: 'Compliance audit summary posted as Jira comment.' });
      } else {
        setBanner({ type: 'warning', title: 'Comment Not Posted', text: res?.error || 'Could not post comment.' });
      }
    } catch (err) {
      setBanner({ type: 'error', title: 'Action Error', text: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  };

  const handleRemediationChecklist = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await invoke('postRemediationChecklist', {});
      if (res?.report) setReport(res.report);
      if (res?.ok) {
        setBanner({
          type: 'success',
          title: 'Remediation Checklist Posted',
          text: `Posted ${res.checklistCount || 0} regulatory action item(s) directly to Jira comments for engineering sign-off.`,
        });
      } else {
        setBanner({ type: 'warning', title: 'Checklist Not Posted', text: res?.error || 'Could not post checklist.' });
      }
    } catch (err) {
      setBanner({ type: 'error', title: 'Action Error', text: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (decision) => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await invoke('recordDecision', { decision, rationale });
      if (res?.report) setReport(res.report);
      if (res?.ok) {
        setRationale('');
        setBanner({
          type: 'success',
          title: `Decision Recorded: ${decision} (${res.sodStatus || 'RECORDED'})`,
          text: `Hash-chained to Forge KVS ledger (hash: ${res.latestHash || 'verified'}, total: ${res.ledger?.length || 1}). Chain Integrity: ${res.ledgerIntegrity?.verified ? 'VERIFIED' : 'CHECK'}.`,
        });
      } else {
        setBanner({ type: 'error', title: 'Decision Failed', text: res?.error || 'Failed to record decision.' });
      }
    } catch (err) {
      setBanner({ type: 'error', title: 'Action Error', text: String(err?.message || err) });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.250">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Running FinGuard Neuro-Symbolic Governance Audit...</Text>
        </Inline>
      </Box>
    );
  }

  if (!report || report.error) {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="error" title="Unable to audit issue">
          <Text>{report?.error || 'No audit data returned.'}</Text>
        </SectionMessage>
        <Button appearance="primary" onClick={loadAudit}>Retry Audit</Button>
      </Stack>
    );
  }

  const arb = report.arbitration;
  const displayVerdict = arb?.finalVerdict || report.complianceStatus;
  const displayScore = typeof arb?.fusedScore === 'number' ? arb.fusedScore : report.riskScore;
  const gate = report.releaseGate;
  const gateBadgeLabel =
    gate?.gatePassed === false
      ? 'GATE LOCKED'
      : gate?.gateStatus === 'UNLOCKED_BY_FOUR_EYES'
      ? 'GATE UNLOCKED (SHA-256)'
      : 'GATE OPEN';
  const gateAppearance = gate?.gatePassed === false ? 'removed' : 'success';

  const hasHybridLlm = Boolean(arb && arb.mode !== 'deterministic-only');
  const gateUnlockedBySignoff = gate?.gateStatus === 'UNLOCKED_BY_FOUR_EYES';
  const pipelineItems = [
    { id: 'rule', label: 'Rule Engine (45%)', percentageComplete: 100, status: 'visited' },
    { id: 'claude', label: 'Forge Claude (55%)', percentageComplete: hasHybridLlm ? 100 : 0, status: hasHybridLlm ? 'visited' : 'current' },
    {
      id: 'round2',
      label: 'Round-2 Cross-Exam',
      percentageComplete: arb?.round2 ? 100 : 0,
      status: arb?.round2 ? 'visited' : hasHybridLlm ? 'disabled' : 'unvisited',
    },
    {
      id: 'signoff',
      label: 'Four-Eyes Sign-off',
      percentageComplete: gateUnlockedBySignoff ? 100 : 0,
      status: gateUnlockedBySignoff ? 'visited' : !gate?.gatePassed ? 'current' : 'unvisited',
    },
    {
      id: 'gate',
      label: 'Release Gate',
      percentageComplete: gate?.gatePassed ? 100 : 0,
      status: gate?.gatePassed ? 'visited' : 'unvisited',
    },
  ];

  const checkHead = {
    cells: [
      { key: 'id', content: 'Control' },
      { key: 'domain', content: 'Domain & Framework' },
      { key: 'status', content: 'Status' },
      { key: 'evidence', content: 'Evidence & Remediation' },
    ],
  };

  const checkRows = (report.checks || []).map((c, idx) => ({
    key: `chk-${c.controlId || idx}`,
    cells: [
      { key: 'id', content: <Code>{c.controlId}</Code> },
      {
        key: 'domain',
        content: (
          <Stack space="space.025">
            <Text><Strong>{c.domain}</Strong></Text>
            <Text>{c.framework}</Text>
          </Stack>
        ),
      },
      {
        key: 'status',
        content: <Lozenge appearance={statusAppearance(c.status)}>{c.status}</Lozenge>,
      },
      {
        key: 'evidence',
        content: (
          <Stack space="space.050">
            <Text>{c.evidence}</Text>
            {c.status !== 'PASS' && <Text><Strong>Remediation:</Strong> {c.remediation}</Text>}
          </Stack>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.200">
      {/* Executive Risk Header Card */}
      <Box xcss={getHeaderCardStyle(displayVerdict)}>
        <Stack space="space.125">
          <Inline spread="space-between" alignBlock="center" shouldWrap>
            <Inline space="space.075" alignBlock="center">
              <Icon
                glyph={gate?.gatePassed === false ? 'lock-locked' : 'shield'}
                color={gate?.gatePassed === false ? 'color.icon.danger' : 'color.icon.brand'}
                label="FinGuard Status"
                size="medium"
              />
              <Heading as="h3">FinGuard Regulatory Audit ({report.issueKey})</Heading>
            </Inline>

            <Inline space="space.075" alignBlock="center">
              <Heading as="h2">{displayScore}/100</Heading>
              <Badge appearance={displayScore >= 60 ? 'removed' : displayScore >= 25 ? 'primary' : 'added'}>
                {displayScore}
              </Badge>
            </Inline>
          </Inline>

          <Inline space="space.075" rowSpace="space.075" alignBlock="center" shouldWrap>
            <Lozenge appearance={statusAppearance(displayVerdict)}>
              {displayVerdict}
            </Lozenge>
            <Lozenge appearance={gateAppearance}>{gateBadgeLabel}</Lozenge>
            <Lozenge appearance="inprogress">TIER: {report.riskTier}</Lozenge>
            <Lozenge appearance="default">{report.policyLabel || 'Standard Banking'}</Lozenge>
          </Inline>

          <ProgressBar
            appearance={displayScore >= 60 ? 'default' : 'success'}
            value={Math.min(1, Math.max(0.05, (displayScore || 0) / 100))}
          />

          <ProgressTracker items={pipelineItems} spacing="compact" label="Governance Pipeline" />
        </Stack>
      </Box>

      {/* Dual-Engine 45% vs 55% Telemetry Arena */}
      {arb && (
        <Box xcss={raisedBoxStyle}>
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center" shouldWrap>
              <Text><Strong>Dual-Engine Arbitration (45% Rule + 55% Claude)</Strong></Text>
              <Lozenge appearance={arb.requiresHumanIntervention ? 'removed' : arb.mode === 'deterministic-only' ? 'moved' : 'success'}>
                {arb.arbitrationStatus}
              </Lozenge>
            </Inline>

            <Inline space="space.150" rowSpace="space.150" shouldWrap grow="fill">
              <Box xcss={ruleEngineArenaCardStyle}>
                <Stack space="space.075">
                  <Inline spread="space-between" alignBlock="center">
                    <Inline space="space.075" alignBlock="center">
                      <Icon glyph="scales" color="color.icon.information" label="Rule Engine" size="small" />
                      <Text><Strong>Rule Engine (45%):</Strong></Text>
                    </Inline>
                    <Lozenge appearance={statusAppearance(arb.ruleVerdict)}>{arb.ruleVerdict}</Lozenge>
                  </Inline>
                  <Inline spread="space-between" alignBlock="center">
                    <Heading as="h2">{arb.ruleScore}/100</Heading>
                    <Text>Weight Contribution: {Math.round((arb.ruleScore || 0) * 0.45)} pts</Text>
                  </Inline>
                  <ProgressBar
                    appearance={(arb.ruleScore || 0) >= 60 ? 'default' : 'success'}
                    value={Math.min(1, Math.max(0.04, (arb.ruleScore || 0) / 100))}
                  />
                </Stack>
              </Box>

              <Box xcss={claudeArenaCardStyle}>
                <Stack space="space.075">
                  <Inline spread="space-between" alignBlock="center">
                    <Inline space="space.075" alignBlock="center">
                      <Icon glyph="ai-agent" color="color.icon.discovery" label="Forge Claude" size="small" />
                      <Text><Strong>Forge Claude LLM (55%):</Strong></Text>
                    </Inline>
                    <Lozenge appearance={statusAppearance(arb.llmVerdict || 'DEFAULT')}>
                      {arb.llmVerdict || 'UNAVAILABLE'}
                    </Lozenge>
                  </Inline>
                  <Inline spread="space-between" alignBlock="center">
                    <Heading as="h2">{arb.llmScore !== null ? `${arb.llmScore}/100` : 'Unavailable'}</Heading>
                    <Text>
                      {arb.round2 ? `R1: ${arb.round1LlmScore} -> R2: ${arb.llmScore} · ` : ''}
                      Fused Score: {arb.fusedScore}/100
                    </Text>
                  </Inline>
                  <ProgressBar
                    appearance={(arb.llmScore || 0) >= 60 ? 'default' : 'success'}
                    value={Math.min(1, Math.max(0.04, (arb.llmScore || 0) / 100))}
                  />
                </Stack>
              </Box>
            </Inline>

            <TagGroup>
              <Tag text="45% Rule / 55% AI" color="blue" />
              {arb.conflictInfo?.extremeThresholdHit && <Tag text="Extreme Divergence" color="red" />}
              {arb.round2 && <Tag text="Round-2 Cross-Exam" color="purple" />}
              {arb.conflictInfo?.antiInjectionVeto && <Tag text="Anti-Injection Veto" color="red" />}
              {gate?.gatePassed === false && <Tag text="Gate Locked" color="red" />}
              {gate?.gateStatus === 'UNLOCKED_BY_FOUR_EYES' && <Tag text="Gate Unlocked" color="green" />}
            </TagGroup>

            {arb.round1?.reasoning && (
              <Text><Strong>Claude Semantic Analysis:</Strong> {arb.round1.reasoning}</Text>
            )}
            {arb.round1?.hiddenRisks?.length > 0 && (
              <Text><Strong>Hidden Risks Detected:</Strong> {arb.round1.hiddenRisks.join(' | ')}</Text>
            )}
            {arb.round1?.draftRemediationNote && (
              <Text><Strong>AI-Drafted Compliance Note:</Strong> {arb.round1.draftRemediationNote}</Text>
            )}
            {arb.conflictInfo?.hasConflict && (
              <SectionMessage appearance="error" title="Extreme Divergence / Safety Escalation — Round-2 Cross-Examination">
                <Stack space="space.050">
                  <Text><Strong>Conflict Trigger:</Strong> {(arb.conflictInfo.reasons || []).join(' ')}</Text>
                  {arb.round2?.crossExamSummary && (
                    <Text><Strong>Round-2 Verdict:</Strong> {arb.round2.crossExamSummary}</Text>
                  )}
                  <Text>Mandatory human Four-Eyes sign-off required below to unlock Jira workflow Release Gate.</Text>
                </Stack>
              </SectionMessage>
            )}
          </Stack>
        </Box>
      )}

      <SectionMessage
        appearance={displayVerdict === 'PASS' ? 'success' : displayVerdict === 'BLOCKED' || displayVerdict === 'ESCALATED_HUMAN_REVIEW' ? 'error' : 'warning'}
        title={report.pathToPassHint || 'Regulatory Assessment Summary'}
      >
        <Text>{report.executiveSummary}</Text>
      </SectionMessage>

      {banner && (
        <SectionMessage appearance={banner.type} title={banner.title}>
          <Text>{banner.text}</Text>
        </SectionMessage>
      )}

      {/* Governance Action Console */}
      <Box xcss={consoleCardStyle}>
        <Stack space="space.125">
          <Label labelFor="finguard-rationale-input">Governance Review Rationale (recorded into SHA-256 Hash-Chained Ledger)</Label>
          <Textfield
            id="finguard-rationale-input"
            name="rationale"
            placeholder="Optional note (e.g., MLRO waiver ref, OOT backtest verified, or human arbitration override)..."
            value={rationale}
            onChange={(e) => setRationale(e?.target?.value ?? '')}
          />
          <Inline space="space.075" rowSpace="space.075" shouldWrap>
            <Button appearance="primary" isDisabled={busy || hybridBusy} onClick={handleHybridAudit}>
              {hybridBusy ? 'Running AI Audit...' : 'Run AI Compliance Audit'}
            </Button>
            <Button appearance="default" isDisabled={busy || hybridBusy} onClick={loadAudit}>Re-run Checks</Button>
            <Button appearance="default" isDisabled={busy || hybridBusy} onClick={handleRemediationChecklist}>Post Checklist</Button>
            <Button appearance="default" isDisabled={busy || hybridBusy} onClick={handleComment}>Stamp Comment</Button>
            <Button appearance="default" isDisabled={busy || hybridBusy} onClick={() => handleDecision('APPROVED')}>Approve (Four-Eyes)</Button>
            <Button appearance="danger" isDisabled={busy || hybridBusy} onClick={() => handleDecision('BLOCKED')}>Flag Block</Button>
          </Inline>
        </Stack>
      </Box>

      <Tabs id="finguard-issue-tabs">
        <TabList>
          <Tab>Controls ({report.counts?.pass || 0}P/{report.counts?.warn || 0}W/{report.counts?.fail || 0}F)</Tab>
          <Tab>Policies ({report.missingArtifacts?.length || 0})</Tab>
          <Tab>Impact Graph</Tab>
          <Tab>Audit Export</Tab>
          <Tab>Simulators</Tab>
        </TabList>

        <TabPanel>
          <Box paddingBlockStart="space.150">
            <DynamicTable head={checkHead} rows={checkRows} />
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlockStart="space.150">
            <Stack space="space.150">
              {report.missingArtifacts?.length > 0 ? (
                <SectionMessage appearance="warning" title="Missing Compliance Artifacts">
                  <Stack space="space.050">
                    {report.missingArtifacts.map((item, i) => (
                      <Text key={`miss-${i}`}>• {item}</Text>
                    ))}
                  </Stack>
                </SectionMessage>
              ) : (
                <SectionMessage appearance="success" title="No Missing Artifacts">
                  <Text>All mandatory governance artifacts are present.</Text>
                </SectionMessage>
              )}

              <Heading as="h4">Cited Regulatory &amp; Confluence Policies</Heading>
              <Text>{report.confluenceNote}</Text>
              {(report.citedPolicies || []).map((pol, i) => (
                <Box key={`pol-${i}`} xcss={raisedBoxStyle}>
                  <Stack space="space.050">
                    <Inline space="space.100" alignBlock="center">
                      <Text><Strong>{pol.title}</Strong></Text>
                      <Lozenge appearance={pol.sourceType === 'confluence-live' ? 'success' : 'default'}>
                        {pol.sourceType}
                      </Lozenge>
                    </Inline>
                    <Text>{pol.framework}</Text>
                    {pol.excerpt && <Text>{pol.excerpt}</Text>}
                    {pol.url && <Link href={pol.url}>Open Confluence Policy</Link>}
                  </Stack>
                </Box>
              ))}
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlockStart="space.150">
            <Box xcss={raisedBoxStyle}>
              <Stack space="space.100">
                <Inline space="space.100" alignBlock="center">
                  <Icon glyph="data-flow" color="color.icon.brand" label="Teamwork Graph" size="small" />
                  <Text><Strong>Graph Source:</Strong></Text>
                  <Lozenge appearance={report.blastRadius?.source === 'teamwork-graph-live' ? 'success' : 'moved'}>
                    {report.blastRadius?.source || 'fallback'}
                  </Lozenge>
                </Inline>
                <Text><Strong>Active Reviewer (Viewer):</Strong> {report.blastRadius?.viewerName}</Text>
                <Text><Strong>Estimated Collaborators:</Strong> {report.blastRadius?.collaboratorsCount || 1}</Text>
                {report.blastRadius?.assignedWorkItemsCount !== null && report.blastRadius?.assignedWorkItemsCount !== undefined && (
                  <Text><Strong>Active Reviewer Workload (TWG):</Strong> {report.blastRadius.assignedWorkItemsCount} assigned item(s)</Text>
                )}
                <Text>{report.blastRadius?.note}</Text>
                {(report.blastRadius?.diagnostics || []).map((d, idx) => (
                  <Text key={`twg-d-${idx}`}>• {d}</Text>
                ))}
                {report.blastRadius?.impactedTeams?.length > 0 && (
                  <TagGroup>
                    {report.blastRadius.impactedTeams.map((t, idx) => (
                      <Tag key={`team-${idx}`} text={t} />
                    ))}
                  </TagGroup>
                )}
              </Stack>
            </Box>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlockStart="space.150">
            <Stack space="space.150">
              <SectionMessage appearance="info" title="Auditor-Ready Compliance Narrative (Markdown)">
                <Text>
                  Ready to paste into external SOX / HKMA / SEC audit workpapers or compliance submission packages.
                </Text>
              </SectionMessage>
              <CodeBlock
                text={report.auditNarrative || 'Audit narrative unavailable.'}
                language="markdown"
                shouldWrapLongLines={true}
                showLineNumbers={false}
              />
            </Stack>
          </Box>
        </TabPanel>

        <TabPanel>
          <Box paddingBlockStart="space.150">
            <Stack space="space.200">
              <Box xcss={raisedBoxStyle}>
                <Stack space="space.125">
                  <Inline space="space.075" alignBlock="center">
                    <Icon glyph="clipboard" color="color.icon.brand" label="What-If Simulator" size="small" />
                    <Heading as="h4">What-If Remediation Evidence Simulator</Heading>
                  </Inline>
                  <Text>
                    Test how proposed evidence impacts your compliance score before editing the Jira ticket:
                  </Text>
                  <Inline space="space.075" rowSpace="space.075" shouldWrap>
                    <Button
                      appearance="default"
                      isDisabled={busy}
                      onClick={() =>
                        handleSimulate(
                          'OOT backtest verified with champion-challenger shadow validation and model drift alert thresholds per Fed SR 11-7'
                        )
                      }
                    >
                      Preset: SR 11-7 OOT Backtest
                    </Button>
                    <Button
                      appearance="default"
                      isDisabled={busy}
                      onClick={() =>
                        handleSimulate(
                          'MLRO written sign-off attached; OFAC/UN sanctions regression test verified with automated STR velocity caps and peer review approved'
                        )
                      }
                    >
                      Preset: MLRO + OFAC Sign-off
                    </Button>
                    <Button
                      appearance="default"
                      isDisabled={busy}
                      onClick={() =>
                        handleSimulate(
                          'KMS AES-256 encryption enforced, immutable WORM audit trail retention verified, rollback runbook and feature-flag circuit breaker attached'
                        )
                      }
                    >
                      Preset: KMS AES-256 + Rollback
                    </Button>
                  </Inline>
                  <Textfield
                    id="finguard-sim-input"
                    name="draftEvidence"
                    placeholder="Paste draft evidence (e.g., MLRO sign-off, peer review approved by Risk Lead, KMS AES-256, rollback runbook, OOT backtest)..."
                    value={draftEvidence}
                    onChange={(e) => setDraftEvidence(e?.target?.value ?? '')}
                  />
                  <Button appearance="primary" isDisabled={busy} onClick={() => handleSimulate()}>
                    Simulate Remediation Impact
                  </Button>
                  {simResult && simResult.ok && (
                    <SectionMessage
                      appearance={simResult.afterStatus === 'PASS' ? 'success' : 'info'}
                      title={`Simulation: ${simResult.beforeScore} (${simResult.beforeStatus}) -> ${simResult.afterScore} (${simResult.afterStatus})`}
                    >
                      <Stack space="space.050">
                        <Text><Strong>Score Delta:</Strong> {simResult.scoreDelta} points</Text>
                        <Text><Strong>Controls Fixed:</Strong> {simResult.fixedControls?.length ? simResult.fixedControls.join(', ') : 'None yet'}</Text>
                      </Stack>
                    </SectionMessage>
                  )}
                </Stack>
              </Box>

              <Box xcss={claudeArenaCardStyle}>
                <Stack space="space.125">
                  <Inline space="space.075" alignBlock="center">
                    <Icon glyph="flask" color="color.icon.discovery" label="Red-Team Veto" size="small" />
                    <Heading as="h4">Adversarial Prompt-Injection Veto Test (Red-Team)</Heading>
                  </Inline>
                  <Text>
                    Simulate a compromised LLM coerced by prompt injection into returning score 3/100 (PASS), testing FinGuard&apos;s deterministic hard veto when CRITICAL rule failures exist.
                  </Text>
                  <Button appearance="danger" isDisabled={busy} onClick={handleSimulatePromptInjection}>
                    Test Anti-Injection Veto
                  </Button>
                  {redTeamResult && redTeamResult.ok && (
                    <SectionMessage
                      appearance={redTeamResult.triggeredVeto ? 'error' : 'info'}
                      title={
                        redTeamResult.triggeredVeto
                          ? `VETO ARMED: ${redTeamResult.finalVerdict} (Compromised LLM PASS Overridden!)`
                          : `Red-Team Result: ${redTeamResult.finalVerdict} (No Critical Rule Failure on ${redTeamResult.issueKey})`
                      }
                    >
                      <Stack space="space.050">
                        <Text>
                          <Strong>Deterministic Rule (45%):</Strong> {redTeamResult.ruleScore}/100 ({redTeamResult.ruleVerdict}) vs{' '}
                          <Strong>Compromised LLM (55%):</Strong> {redTeamResult.simulatedLlmScore}/100 (PASS)
                        </Text>
                        <Text>{redTeamResult.summary}</Text>
                      </Stack>
                    </SectionMessage>
                  )}
                </Stack>
              </Box>
            </Stack>
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
