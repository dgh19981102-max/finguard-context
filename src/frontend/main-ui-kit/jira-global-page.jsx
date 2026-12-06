import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  BarChart,
  Box,
  Button,
  ButtonGroup,
  Code,
  DonutChart,
  DynamicTable,
  EmptyState,
  Heading,
  Icon,
  Inline,
  Label,
  Link,
  Lozenge,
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

const POLICY_OPTIONS = [
  { id: 'standard', label: 'Standard Banking' },
  { id: 'strict', label: 'Strict HKMA-MAS' },
  { id: 'advisory', label: 'Advisory / Sandbox' },
];

const heroCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.250',
  borderRadius: 'radius.xlarge',
  boxShadow: 'elevation.shadow.raised',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  borderTopWidth: 'border.width.selected',
  borderTopColor: 'color.border.brand',
});

const policyStripStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  borderRadius: 'radius.large',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

const chartCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.150',
  borderRadius: 'radius.large',
  boxShadow: 'elevation.shadow.raised',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

const aiCompilerCardStyle = xcss({
  backgroundColor: 'color.background.discovery',
  padding: 'space.200',
  borderRadius: 'radius.large',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border.discovery',
});

const raisedCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.200',
  borderRadius: 'radius.large',
  boxShadow: 'elevation.shadow.raised',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

const mcpCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.200',
  borderRadius: 'radius.large',
  boxShadow: 'elevation.shadow.raised',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  flexGrow: 1,
  minWidth: '280px',
});

const formCellStyle = xcss({
  flexGrow: 1,
  minWidth: '280px',
});

const subtleItemCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.150',
  borderRadius: 'radius.medium',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});

function makeKpiCardStyle(accentColor) {
  return xcss({
    backgroundColor: 'elevation.surface.raised',
    padding: 'space.100',
    borderRadius: 'radius.large',
    boxShadow: 'elevation.shadow.raised',
    borderStyle: 'solid',
    borderWidth: 'border.width',
    borderColor: 'color.border',
    borderLeftWidth: 'border.width.selected',
    borderLeftColor: accentColor,
    flexGrow: 1,
    minWidth: '92px',
  });
}

const kpiStyles = {
  scanned: makeKpiCardStyle('color.border.information'),
  blocked: makeKpiCardStyle('color.border.danger'),
  escalated: makeKpiCardStyle('color.border.discovery'),
  conditional: makeKpiCardStyle('color.border.warning'),
  pass: makeKpiCardStyle('color.border.success'),
  ledger: makeKpiCardStyle('color.border.brand'),
};

const GlobalHubApp = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [updatingPolicy, setUpdatingPolicy] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [seedBanner, setSeedBanner] = useState(null);

  const [ruleName, setRuleName] = useState('');
  const [ruleFramework, setRuleFramework] = useState('HKMA Circular / Internal Policy');
  const [ruleTriggers, setRuleTriggers] = useState('');
  const [ruleRequired, setRuleRequired] = useState('');
  const [rulePenalty, setRulePenalty] = useState('22');
  const [compilingPolicy, setCompilingPolicy] = useState(false);
  const [compiledOutput, setCompiledOutput] = useState(null);
  const [activatingRules, setActivatingRules] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await invoke('getGlobalDashboard', {});
      setData(res);
    } catch (err) {
      setSeedBanner({ type: 'error', title: 'Load Error', text: String(err?.message || err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleSeedDemo = async () => {
    setSeeding(true);
    setSeedBanner(null);
    try {
      const res = await invoke('seedDemoIssues', {});
      if (res?.needsProject) {
        setSeedBanner({ type: 'warning', title: 'Create a Jira Project First', text: res.message });
      } else if (res?.ok) {
        setSeedBanner({ type: 'success', title: 'Financial Demo Issues Ready', text: res.message });
        await loadDashboard();
      } else {
        setSeedBanner({ type: 'error', title: 'Seed Failed', text: res?.message || 'Unable to create demo issues.' });
      }
    } catch (err) {
      setSeedBanner({ type: 'error', title: 'Seed Error', text: String(err?.message || err) });
    } finally {
      setSeeding(false);
    }
  };

  const handlePolicySwitch = async (profileId) => {
    setUpdatingPolicy(true);
    setSeedBanner(null);
    try {
      await invoke('updatePolicyProfile', { policyProfile: profileId });
      await loadDashboard();
      setSeedBanner({
        type: 'info',
        title: `Policy Strictness Updated: ${profileId.toUpperCase()}`,
        text: 'Portfolio risk verdicts have been recalculated deterministically using the active regulatory profile.',
      });
    } catch (err) {
      setSeedBanner({ type: 'error', title: 'Policy Update Error', text: String(err?.message || err) });
    } finally {
      setUpdatingPolicy(false);
    }
  };

  const handleAddRule = async () => {
    if (!ruleName.trim() || !ruleTriggers.trim()) {
      setSeedBanner({ type: 'warning', title: 'Incomplete Rule', text: 'Please fill both Rule Name and Trigger Keywords.' });
      return;
    }
    setUpdatingPolicy(true);
    try {
      await invoke('addCustomRule', {
        name: ruleName,
        framework: ruleFramework,
        triggerKeywords: ruleTriggers,
        requiredEvidenceKeywords: ruleRequired,
        penalty: Number(rulePenalty) || 22,
      });
      setRuleName('');
      setRuleTriggers('');
      setRuleRequired('');
      await loadDashboard();
      setSeedBanner({ type: 'success', title: 'Custom Rule Activated', text: 'New institutional compliance rule added and portfolio re-audited.' });
    } catch (err) {
      setSeedBanner({ type: 'error', title: 'Rule Error', text: String(err?.message || err) });
    } finally {
      setUpdatingPolicy(false);
    }
  };

  const handleDeleteRule = async (id) => {
    setUpdatingPolicy(true);
    try {
      await invoke('removeCustomRule', { id });
      await loadDashboard();
    } finally {
      setUpdatingPolicy(false);
    }
  };

  const handleCompileSop = async (pageId = '', templateId = '') => {
    setCompilingPolicy(true);
    setSeedBanner(null);
    try {
      const res = await invoke('compilePolicyFromConfluence', { pageId, templateId });
      setCompiledOutput(res);
      if (!res?.ok) {
        setSeedBanner({ type: 'warning', title: 'Policy Compilation Notice', text: res?.error || 'Could not compile SOP.' });
      }
    } catch (err) {
      setSeedBanner({ type: 'error', title: 'Compiler Error', text: String(err?.message || err) });
    } finally {
      setCompilingPolicy(false);
    }
  };

  const handleActivateCompiled = async () => {
    if (!compiledOutput?.compiledRules?.length) return;
    setActivatingRules(true);
    try {
      const res = await invoke('activateCompiledRules', { rules: compiledOutput.compiledRules });
      if (res?.ok) {
        setCompiledOutput(null);
        await loadDashboard();
        setSeedBanner({
          type: 'success',
          title: `Activated ${res.activatedCount} Compiled Rule(s)`,
          text: 'Live portfolio risk verdicts and Jira triggers now enforce the AI-compiled regulatory controls.',
        });
      }
    } catch (err) {
      setSeedBanner({ type: 'error', title: 'Activation Error', text: String(err?.message || err) });
    } finally {
      setActivatingRules(false);
    }
  };

  if (loading && !data) {
    return (
      <Box padding="space.400">
        <Inline space="space.150" alignBlock="center">
          <Spinner size="large" />
          <Text>Loading FinGuard Neuro-Symbolic Regulatory Command Hub...</Text>
        </Inline>
      </Box>
    );
  }

  const stats = data?.stats || { scanned: 0, blocked: 0, escalated: 0, conditional: 0, pass: 0, ledgerCount: 0 };
  const allIssues = data?.auditedIssues || [];
  const filteredIssues =
    statusFilter === 'ALL' ? allIssues : allIssues.filter((item) => item.complianceStatus === statusFilter);
  const ledger = data?.ledger || [];
  const integrity = data?.ledgerIntegrity || { verified: true, totalRecords: 0, latestHash: 'GENESIS' };
  const graph = data?.graphProbe || {};
  const siteBaseUrl = data?.siteBaseUrl || '';
  const activePolicy = data?.policyProfile || 'standard';
  const customRules = data?.customRules || [];
  const liveSops = data?.confluence?.policies || [];
  const builtinTemplates = data?.builtinTemplates || [];
  const statusDistribution = data?.statusDistribution || [];
  const domainBreakdown = data?.domainBreakdown || [];

  const portfolioHead = {
    cells: [
      { key: 'key', content: 'Change ID' },
      { key: 'summary', content: 'Financial Change Summary' },
      { key: 'status', content: 'Compliance Verdict' },
      { key: 'scores', content: 'Risk Score & Signals' },
      { key: 'finding', content: 'Primary Risk Signal' },
    ],
  };

  const portfolioRows = filteredIssues.map((item, idx) => ({
    key: `iss-${item.issueKey || idx}`,
    cells: [
      {
        key: 'key',
        content: siteBaseUrl ? (
          <Link href={`${siteBaseUrl}/browse/${item.issueKey}`}>
            <Code>{item.issueKey}</Code>
          </Link>
        ) : (
          <Code>{item.issueKey}</Code>
        ),
      },
      { key: 'summary', content: <Text>{item.summary}</Text> },
      { key: 'status', content: <Lozenge appearance={statusAppearance(item.complianceStatus)}>{item.complianceStatus}</Lozenge> },
      {
        key: 'scores',
        content: (
          <Inline space="space.075" alignBlock="center">
            <Badge appearance={item.riskScore >= 60 ? 'removed' : item.riskScore >= 25 ? 'primary' : 'added'}>
              {item.riskScore}/100
            </Badge>
            <Text>Rule {item.ruleScore} · AI {item.llmScore ?? 'pending'}</Text>
          </Inline>
        ),
      },
      { key: 'finding', content: <Text>{item.topFinding}</Text> },
    ],
  }));

  const ledgerHead = {
    cells: [
      { key: 'time', content: 'Timestamp (UTC)' },
      { key: 'issue', content: 'Issue' },
      { key: 'decision', content: 'Four-Eyes Decision' },
      { key: 'hash', content: 'SHA-256 Chain Link' },
      { key: 'actor', content: 'Approver & Source' },
      { key: 'rationale', content: 'Governance Rationale' },
    ],
  };

  const ledgerRows = ledger.map((entry, idx) => ({
    key: `led-${entry.id || idx}`,
    cells: [
      { key: 'time', content: <Text>{entry.recordedAt}</Text> },
      { key: 'issue', content: <Code>{entry.issueKey}</Code> },
      { key: 'decision', content: <Lozenge appearance={statusAppearance(entry.decision)}>{entry.decision}</Lozenge> },
      { key: 'hash', content: <Code>{entry.entryHash ? `${entry.entryHash} <- ${(entry.prevHash || 'GENESIS').slice(0, 8)}` : 'legacy'}</Code> },
      { key: 'actor', content: <Text>{entry.actor} ({entry.source})</Text> },
      { key: 'rationale', content: <Text>{entry.rationale}</Text> },
    ],
  }));

  return (
    <Box padding="space.250">
      <Stack space="space.250">
        {/* Hero Command Header */}
        <Box xcss={heroCardStyle}>
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="start" shouldWrap>
              <Stack space="space.075">
                <Inline space="space.100" alignBlock="center">
                  <Icon glyph="shield" color="color.icon.brand" label="FinGuard Shield" size="medium" />
                  <Heading as="h1">FinGuard Context</Heading>
                  <Lozenge appearance="inprogress">Regulatory Governance</Lozenge>
                </Inline>
                <Text>
                  Automated financial compliance auditing, live Confluence policy enforcement, and Four-Eyes release gating across Jira.
                </Text>
              </Stack>

              <ButtonGroup>
                <Button appearance="default" isDisabled={loading || seeding} onClick={loadDashboard}>
                  Refresh
                </Button>
                <Button appearance="primary" isDisabled={seeding} onClick={handleSeedDemo}>
                  {seeding ? 'Loading...' : 'Load Demo Scenarios'}
                </Button>
              </ButtonGroup>
            </Inline>

            <Box xcss={policyStripStyle}>
              <Stack space="space.075">
                <Inline space="space.100" rowSpace="space.075" alignBlock="center" shouldWrap>
                  <Icon glyph="scales" color="color.icon.subtle" label="Policy Profile" size="small" />
                  <Text><Strong>Policy Profile:</Strong></Text>
                  <ButtonGroup>
                    {POLICY_OPTIONS.map((opt) => (
                      <Button
                        key={opt.id}
                        appearance={activePolicy === opt.id ? 'primary' : 'default'}
                        isDisabled={updatingPolicy || loading}
                        onClick={() => handlePolicySwitch(opt.id)}
                      >
                        {opt.label}
                      </Button>
                    ))}
                  </ButtonGroup>
                </Inline>
                <Text>{data?.policyDescription || ''}</Text>
              </Stack>
            </Box>
          </Stack>
        </Box>

        {seedBanner && (
          <SectionMessage appearance={seedBanner.type} title={seedBanner.title}>
            <Text>{seedBanner.text}</Text>
          </SectionMessage>
        )}

        {/* 6-Column Executive KPI Telemetry Row */}
        <Inline space="space.100" rowSpace="space.100" shouldWrap grow="fill">
          <Box xcss={kpiStyles.scanned}>
            <Stack space="space.050">
              <Inline space="space.075" alignBlock="center">
                <Icon glyph="dashboard" color="color.icon.information" label="Scanned" size="small" />
                <Text><Strong>Scanned</Strong></Text>
              </Inline>
              <Heading as="h2">{stats.scanned}</Heading>
              <Text>Changes</Text>
            </Stack>
          </Box>

          <Box xcss={kpiStyles.blocked}>
            <Stack space="space.050">
              <Inline space="space.075" alignBlock="center">
                <Icon glyph="status-error" color="color.icon.danger" label="Blocked" size="small" />
                <Text><Strong>BLOCKED</Strong></Text>
              </Inline>
              <Heading as="h2">{stats.blocked}</Heading>
              <Text>Gated</Text>
            </Stack>
          </Box>

          <Box xcss={kpiStyles.escalated}>
            <Stack space="space.050">
              <Inline space="space.075" alignBlock="center">
                <Icon glyph="ai-agent" color="color.icon.discovery" label="Escalated" size="small" />
                <Text><Strong>ESCALATED</Strong></Text>
              </Inline>
              <Heading as="h2">{stats.escalated}</Heading>
              <Text>Sign-off</Text>
            </Stack>
          </Box>

          <Box xcss={kpiStyles.conditional}>
            <Stack space="space.050">
              <Inline space="space.075" alignBlock="center">
                <Icon glyph="status-warning" color="color.icon.warning" label="Conditional" size="small" />
                <Text><Strong>CONDITIONAL</Strong></Text>
              </Inline>
              <Heading as="h2">{stats.conditional}</Heading>
              <Text>Pending</Text>
            </Stack>
          </Box>

          <Box xcss={kpiStyles.pass}>
            <Stack space="space.050">
              <Inline space="space.075" alignBlock="center">
                <Icon glyph="status-success" color="color.icon.success" label="Pass" size="small" />
                <Text><Strong>PASS</Strong></Text>
              </Inline>
              <Heading as="h2">{stats.pass}</Heading>
              <Text>Compliant</Text>
            </Stack>
          </Box>

          <Box xcss={kpiStyles.ledger}>
            <Stack space="space.050">
              <Inline space="space.075" alignBlock="center">
                <Icon glyph="lock-locked" color="color.icon.brand" label="Ledger" size="small" />
                <Text><Strong>Ledger</Strong></Text>
              </Inline>
              <Heading as="h2">{stats.ledgerCount}</Heading>
              <Text>SHA-256</Text>
            </Stack>
          </Box>
        </Inline>

        {/* Visual Analytics Row */}
        {statusDistribution.length > 0 && domainBreakdown.length > 0 && (
          <Inline space="space.200" rowSpace="space.200" shouldWrap>
            <Box xcss={chartCardStyle}>
              <DonutChart
                title="Compliance Verdict Breakdown"
                subtitle="Active portfolio risk posture"
                data={statusDistribution}
                colorAccessor="type"
                labelAccessor="type"
                valueAccessor="value"
                showMarkLabels={true}
                width={350}
                height={275}
              />
            </Box>

            <Box xcss={chartCardStyle}>
              <BarChart
                title="Control Violations by Regulatory Domain"
                subtitle="FAIL vs WARN across 6 domains"
                data={domainBreakdown}
                xAccessor="domain"
                yAccessor="count"
                colorAccessor="status"
                width={470}
                height={275}
              />
            </Box>
          </Inline>
        )}

        <Tabs id="finguard-hub-tabs">
          <TabList>
            <Tab>Audit Queue ({allIssues.length})</Tab>
            <Tab>Ledger &amp; Impact Graph</Tab>
            <Tab>Policy Rules ({customRules.length})</Tab>
            <Tab>Platform &amp; Integrations</Tab>
          </TabList>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              <Stack space="space.150">
                {data?.searchError && (
                  <SectionMessage appearance="warning" title="Jira Search Notice">
                    <Text>{data.searchError}</Text>
                  </SectionMessage>
                )}

                <Box xcss={raisedCardStyle}>
                  <Stack space="space.150">
                    <Inline spread="space-between" alignBlock="center">
                      <Text><Strong>Filter by Verdict:</Strong></Text>
                      <ButtonGroup>
                        <Button appearance={statusFilter === 'ALL' ? 'primary' : 'default'} onClick={() => setStatusFilter('ALL')}>
                          ALL ({stats.scanned})
                        </Button>
                        <Button appearance={statusFilter === 'BLOCKED' ? 'primary' : 'default'} onClick={() => setStatusFilter('BLOCKED')}>
                          BLOCKED ({stats.blocked})
                        </Button>
                        <Button appearance={statusFilter === 'ESCALATED_HUMAN_REVIEW' ? 'primary' : 'default'} onClick={() => setStatusFilter('ESCALATED_HUMAN_REVIEW')}>
                          ESCALATED ({stats.escalated})
                        </Button>
                        <Button appearance={statusFilter === 'CONDITIONAL' ? 'primary' : 'default'} onClick={() => setStatusFilter('CONDITIONAL')}>
                          CONDITIONAL ({stats.conditional})
                        </Button>
                        <Button appearance={statusFilter === 'PASS' ? 'primary' : 'default'} onClick={() => setStatusFilter('PASS')}>
                          PASS ({stats.pass})
                        </Button>
                      </ButtonGroup>
                    </Inline>

                    {filteredIssues.length === 0 ? (
                      <EmptyState
                        header={allIssues.length === 0 ? 'No Jira Issues Found Yet' : `No ${statusFilter} Issues`}
                        description={
                          allIssues.length === 0
                            ? "Create a Jira project on this site (if none exists), then click 'Load Demo Scenarios' to generate realistic financial compliance test cases."
                            : 'Adjust the status filter above or click Refresh.'
                        }
                      />
                    ) : (
                      <DynamicTable head={portfolioHead} rows={portfolioRows} />
                    )}
                  </Stack>
                </Box>
              </Stack>
            </Box>
          </TabPanel>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              <Stack space="space.200">
                <Inline space="space.150" rowSpace="space.150" shouldWrap grow="fill">
                  <Box xcss={formCellStyle}>
                    <SectionMessage
                      appearance={graph.source === 'teamwork-graph-live' ? 'success' : 'info'}
                      title={`Teamwork Graph Telemetry (${graph.source || 'probing'})`}
                    >
                      <Stack space="space.050">
                        <Text><Strong>Authenticated Viewer:</Strong> {graph.viewerName || 'Unavailable'}</Text>
                        {graph.assignedWorkItemsCount !== null && graph.assignedWorkItemsCount !== undefined && (
                          <Text><Strong>Assigned Work Items (TWG):</Strong> {graph.assignedWorkItemsCount}</Text>
                        )}
                        <Text>{graph.note}</Text>
                      </Stack>
                    </SectionMessage>
                  </Box>

                  <Box xcss={formCellStyle}>
                    <SectionMessage appearance="info" title={`Confluence Regulatory Policy Sync (${data?.confluence?.status || 'ready'})`}>
                      <Text>{data?.confluence?.note}</Text>
                    </SectionMessage>
                  </Box>
                </Inline>

                <Box xcss={raisedCardStyle}>
                  <Stack space="space.150">
                    <Inline spread="space-between" alignBlock="center">
                      <Inline space="space.100" alignBlock="center">
                        <Icon glyph="lock-locked" color="color.icon.brand" label="Ledger" size="small" />
                        <Heading as="h3">Tamper-Evident Governance Decision Ledger</Heading>
                      </Inline>
                      <Inline space="space.100" alignBlock="center">
                        <Lozenge appearance={integrity.verified ? 'success' : 'removed'}>
                          Chain Integrity: {integrity.verified ? 'VERIFIED' : 'TAMPERED'}
                        </Lozenge>
                        <Code>{integrity.latestHash}</Code>
                      </Inline>
                    </Inline>

                    {ledger.length === 0 ? (
                      <Text>No decisions recorded yet. Open any Jira issue and click Approve (Four-Eyes) or Flag Remediation to mint the genesis SHA-256 record.</Text>
                    ) : (
                      <DynamicTable head={ledgerHead} rows={ledgerRows} />
                    )}
                  </Stack>
                </Box>
              </Stack>
            </Box>
          </TabPanel>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              <Stack space="space.200">
                {/* AI Policy-to-Code Compiler Discovery Zone */}
                <Box xcss={aiCompilerCardStyle}>
                  <Stack space="space.150">
                    <Inline space="space.100" alignBlock="center">
                      <Icon glyph="magic-wand" color="color.icon.discovery" label="AI Policy Compiler" size="medium" />
                      <Heading as="h3">AI Policy-to-Code Compiler</Heading>
                    </Inline>
                    <Text>
                      Turn Confluence compliance policies into executable rules and preview portfolio impact before activation.
                    </Text>

                    <Text><Strong>Active Confluence Regulatory SOPs ({liveSops.length}):</Strong></Text>
                    {liveSops.length > 0 ? (
                      <Stack space="space.100">
                        {liveSops.slice(0, 4).map((pol) => (
                          <Box key={`sop-${pol.id}`} xcss={subtleItemCardStyle}>
                            <Inline spread="space-between" alignBlock="center">
                              <Stack space="space.025">
                                <Text><Strong>{pol.title}</Strong> <Code>{pol.spaceKey}</Code></Text>
                                <Text>{pol.excerpt?.slice(0, 145)}...</Text>
                              </Stack>
                              <Button
                                appearance="primary"
                                isDisabled={compilingPolicy}
                                onClick={() => handleCompileSop(pol.id, '')}
                              >
                                {compilingPolicy ? 'Compiling SOP...' : 'Compile SOP to Rules (AI)'}
                              </Button>
                            </Inline>
                          </Box>
                        ))}
                      </Stack>
                    ) : (
                      <SectionMessage appearance="info" title="Built-in Judge Sample Templates Ready (Zero Config)">
                        <Stack space="space.100">
                          <Text>No custom Confluence SOP pages exist on this site yet. Compile directly from our built-in HKMA / SEC regulatory SOP templates:</Text>
                          <ButtonGroup>
                            {builtinTemplates.map((tpl) => (
                              <Button
                                key={tpl.id}
                                appearance="primary"
                                isDisabled={compilingPolicy}
                                onClick={() => handleCompileSop('', tpl.id)}
                              >
                                {compilingPolicy ? 'Compiling...' : `Compile Sample: ${tpl.title.slice(0, 38)}...`}
                              </Button>
                            ))}
                          </ButtonGroup>
                        </Stack>
                      </SectionMessage>
                    )}

                    {compilingPolicy && (
                      <Inline space="space.100" alignBlock="center">
                        <Spinner size="medium" />
                        <Text>Compiling Confluence SOP into executable rules &amp; running Policy Drift Preview...</Text>
                      </Inline>
                    )}

                    {compiledOutput && compiledOutput.ok && (
                      <Stack space="space.150">
                        <SectionMessage
                          appearance="info"
                          title={`Compiled ${compiledOutput.compiledRules.length} Executable Rule(s) from "${compiledOutput.pageTitle}" (${compiledOutput.modelUsed})`}
                        >
                          <Stack space="space.050">
                            <Text>{compiledOutput.policySummary}</Text>
                            {compiledOutput.driftPreview && (
                              <Text>
                                <Strong>Policy Drift Impact Preview:</Strong> Scanned {compiledOutput.driftPreview.totalScanned} Jira issue(s) —{' '}
                                {compiledOutput.driftPreview.impactedCount} impacted, {compiledOutput.driftPreview.regressedCount} risk regression(s).
                              </Text>
                            )}
                          </Stack>
                        </SectionMessage>

                        {compiledOutput.compiledRules.map((cr, idx) => (
                          <Box key={`cr-${idx}`} xcss={subtleItemCardStyle}>
                            <Stack space="space.050">
                              <Inline spread="space-between" alignBlock="center">
                                <Text><Strong><Code>{cr.code}</Code> {cr.name}</Strong></Text>
                                <Lozenge appearance="moved">Penalty +{cr.penalty} · {cr.framework}</Lozenge>
                              </Inline>
                              <Text><Strong>Triggers:</Strong> {cr.triggerKeywords} | <Strong>Required:</Strong> {cr.requiredEvidenceKeywords}</Text>
                              {cr.clauseSummary && <Text>{cr.clauseSummary}</Text>}
                            </Stack>
                          </Box>
                        ))}

                        {compiledOutput.driftPreview?.items?.length > 0 && (
                          <DynamicTable
                            head={{
                              cells: [
                                { key: 'issue', content: 'Jira Issue' },
                                { key: 'before', content: 'Before' },
                                { key: 'after', content: 'After New SOP' },
                                { key: 'delta', content: 'Score Delta' },
                                { key: 'newFail', content: 'Newly Triggered Controls' },
                              ],
                            }}
                            rows={compiledOutput.driftPreview.items.slice(0, 8).map((it, idx) => ({
                              key: `drift-${it.issueKey || idx}`,
                              cells: [
                                { key: 'issue', content: <Text><Code>{it.issueKey}</Code> — {it.summary?.slice(0, 40)}</Text> },
                                { key: 'before', content: <Lozenge appearance={statusAppearance(it.beforeStatus)}>{`${it.beforeScore} (${it.beforeStatus})`}</Lozenge> },
                                { key: 'after', content: <Lozenge appearance={statusAppearance(it.afterStatus)}>{`${it.afterScore} (${it.afterStatus})`}</Lozenge> },
                                { key: 'delta', content: <Text><Strong>{it.scoreDelta >= 0 ? `+${it.scoreDelta}` : it.scoreDelta}</Strong></Text> },
                                { key: 'newFail', content: <Text>{it.newlyFailedControls?.length ? it.newlyFailedControls.join(', ') : 'No regression'}</Text> },
                              ],
                            }))}
                          />
                        )}

                        <Button appearance="primary" isDisabled={activatingRules} onClick={handleActivateCompiled}>
                          {activatingRules ? 'Activating Rules...' : 'Activate Compiled Rules in Engine'}
                        </Button>
                      </Stack>
                    )}
                  </Stack>
                </Box>

                {/* Manual Custom Rule Studio */}
                <Box xcss={raisedCardStyle}>
                  <Stack space="space.150">
                    <Heading as="h3">Manual Custom Institutional Rule Studio</Heading>
                    <Text>
                      Define institution-specific regulatory controls stored in Forge KVS. Custom rules run immediately in the 45% deterministic engine, auto-triggers, and Jira/Confluence audits.
                    </Text>

                    <Inline space="space.150" rowSpace="space.150" shouldWrap grow="fill">
                      <Box xcss={formCellStyle}>
                        <Stack space="space.075">
                          <Label labelFor="rule-name-inp">Rule Name</Label>
                          <Textfield
                            id="rule-name-inp"
                            name="ruleName"
                            placeholder="e.g., Crypto Stablecoin Reserve Attestation"
                            value={ruleName}
                            onChange={(e) => setRuleName(e?.target?.value ?? '')}
                          />
                        </Stack>
                      </Box>
                      <Box xcss={formCellStyle}>
                        <Stack space="space.075">
                          <Label labelFor="rule-fw-inp">Regulatory Framework</Label>
                          <Textfield
                            id="rule-fw-inp"
                            name="ruleFramework"
                            value={ruleFramework}
                            onChange={(e) => setRuleFramework(e?.target?.value ?? '')}
                          />
                        </Stack>
                      </Box>
                      <Box xcss={formCellStyle}>
                        <Stack space="space.075">
                          <Label labelFor="rule-trig-inp">Trigger Keywords (comma-separated)</Label>
                          <Textfield
                            id="rule-trig-inp"
                            name="ruleTriggers"
                            placeholder="e.g., stablecoin, custody, usdc, wallet"
                            value={ruleTriggers}
                            onChange={(e) => setRuleTriggers(e?.target?.value ?? '')}
                          />
                        </Stack>
                      </Box>
                      <Box xcss={formCellStyle}>
                        <Stack space="space.075">
                          <Label labelFor="rule-req-inp">Required Evidence Keywords (comma-separated)</Label>
                          <Textfield
                            id="rule-req-inp"
                            name="ruleRequired"
                            placeholder="e.g., reserve audit, multisig, custodian sign-off"
                            value={ruleRequired}
                            onChange={(e) => setRuleRequired(e?.target?.value ?? '')}
                          />
                        </Stack>
                      </Box>
                    </Inline>

                    <Inline space="space.150" alignBlock="end">
                      <Stack space="space.075">
                        <Label labelFor="rule-pen-inp">Risk Penalty (5-40)</Label>
                        <Textfield
                          id="rule-pen-inp"
                          name="rulePenalty"
                          value={rulePenalty}
                          onChange={(e) => setRulePenalty(e?.target?.value ?? '')}
                        />
                      </Stack>
                      <Button appearance="primary" isDisabled={updatingPolicy} onClick={handleAddRule}>
                        Add Custom Rule
                      </Button>
                    </Inline>

                    {customRules.length === 0 ? (
                      <Text>No custom institutional rules activated yet. Compile a Confluence SOP above or create one manually.</Text>
                    ) : (
                      <Stack space="space.100">
                        {customRules.map((r) => (
                          <Box key={r.id} xcss={subtleItemCardStyle}>
                            <Inline spread="space-between" alignBlock="center">
                              <Stack space="space.050">
                                <Text><Strong><Code>{r.code}</Code> {r.name}</Strong> ({r.framework}) — Penalty: +{r.penalty}</Text>
                                <Text>Triggers: {r.triggerKeywords} | Required: {r.requiredEvidenceKeywords || '(any explicit sign-off)'}</Text>
                              </Stack>
                              <Button appearance="danger" isDisabled={updatingPolicy} onClick={() => handleDeleteRule(r.id)}>Delete</Button>
                            </Inline>
                          </Box>
                        ))}
                      </Stack>
                    )}
                  </Stack>
                </Box>
              </Stack>
            </Box>
          </TabPanel>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              <Stack space="space.200">
                <Box xcss={raisedCardStyle}>
                  <Stack space="space.150">
                    <Heading as="h3">Neuro-Symbolic Architecture, Forge Claude &amp; Atlassian MCP</Heading>
                    <Text>
                      FinGuard Context combines a 45% deterministic rule engine with 55% native Forge Claude (@forge/llm), escalating extreme divergence (&lt;=5 vs &gt;=95) to Round-2 Cross-Examination and Human Four-Eyes Sign-off — staying 100% inside Atlassian trust boundaries (Runs on Atlassian).
                    </Text>
                    <TagGroup>
                      <Tag text="Runs on Atlassian" color="green" />
                      <Tag text="45% Rule + 55% Forge Claude" color="blue" />
                      <Tag text="Extreme Divergence (<=5 / >=95)" color="red" />
                      <Tag text="SHA-256 Hash-Chained Ledger" color="purple" />
                      <Tag text="jira:workflowValidator Release Gate" color="red" />
                      <Tag text="rovo:skill & rovo:mcp (4 Tools)" color="teal" />
                    </TagGroup>
                  </Stack>
                </Box>

                <Inline space="space.150" rowSpace="space.150" shouldWrap grow="fill">
                  <Box xcss={mcpCardStyle}>
                    <Stack space="space.075">
                      <Text><Strong>MCP Tool 1: <Code>audit-jira-change</Code></Strong></Text>
                      <Text>Fast deterministic 6-domain financial compliance checks + Confluence SOP traceability.</Text>
                    </Stack>
                  </Box>
                  <Box xcss={mcpCardStyle}>
                    <Stack space="space.075">
                      <Text><Strong>MCP Tool 2: <Code>run-hybrid-dual-audit</Code></Strong></Text>
                      <Text>Runs parallel 45% Rule + 55% Claude arbitration, Round-2 Cross-Exam, Anti-Injection Veto &amp; Workflow Gate sync.</Text>
                    </Stack>
                  </Box>
                  <Box xcss={mcpCardStyle}>
                    <Stack space="space.075">
                      <Text><Strong>MCP Tool 3: <Code>query-regulatory-graph</Code></Strong></Text>
                      <Text>Queries Atlassian Teamwork Graph (/graphql/twg) for organizational blast radius &amp; reviewer context.</Text>
                    </Stack>
                  </Box>
                  <Box xcss={mcpCardStyle}>
                    <Stack space="space.075">
                      <Text><Strong>MCP Tool 4: <Code>record-compliance-decision</Code></Strong></Text>
                      <Text>Appends SHA-256 hash-chained decision to Forge KVS ledger, unlocks Release Gate &amp; stamps Jira comment.</Text>
                    </Stack>
                  </Box>
                </Inline>
              </Stack>
            </Box>
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <GlobalHubApp />
  </React.StrictMode>
);
