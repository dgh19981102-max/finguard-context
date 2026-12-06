import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Code,
  DynamicTable,
  Heading,
  Icon,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  useProductContext,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function statusAppearance(status) {
  if (status === 'PASS') return 'success';
  if (status === 'BLOCKED' || status === 'ESCALATED_HUMAN_REVIEW') return 'removed';
  if (status === 'CONDITIONAL') return 'moved';
  return 'default';
}

const headerCardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.150',
  borderRadius: 'radius.large',
  boxShadow: 'elevation.shadow.raised',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  borderTopWidth: 'border.width.selected',
  borderTopColor: 'color.border.brand',
});

const aiBannerStyle = xcss({
  backgroundColor: 'color.background.discovery',
  padding: 'space.150',
  borderRadius: 'radius.large',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border.discovery',
});

function makeMiniKpi(accentColor) {
  return xcss({
    backgroundColor: 'elevation.surface.raised',
    padding: 'space.100',
    borderRadius: 'radius.medium',
    borderStyle: 'solid',
    borderWidth: 'border.width',
    borderColor: 'color.border',
    borderLeftWidth: 'border.width.selected',
    borderLeftColor: accentColor,
    flexGrow: 1,
    minWidth: '72px',
  });
}

const kpiMini = {
  total: makeMiniKpi('color.border.information'),
  blocked: makeMiniKpi('color.border.danger'),
  conditional: makeMiniKpi('color.border.warning'),
  pass: makeMiniKpi('color.border.success'),
};

const ConfluenceBylineApp = () => {
  const productContext = useProductContext();
  const contentId = productContext?.extension?.content?.id || '';
  const [ctx, setCtx] = useState(null);
  const [loading, setLoading] = useState(true);
  const [compiling, setCompiling] = useState(false);
  const [compiledRes, setCompiledRes] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);

  const load = async (overrideContentId = contentId) => {
    setLoading(true);
    try {
      const res = await invoke('getConfluenceBylineContext', { contentId: overrideContentId });
      setCtx(res);
    } catch (err) {
      setCtx({ ok: false, error: String(err?.message || err), relatedIssues: [] });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(contentId);
  }, [contentId]);

  const handleCompile = async () => {
    setCompiling(true);
    setStatusMsg(null);
    try {
      const res = await invoke('compilePolicyFromConfluence', { pageId: ctx?.pageId || contentId || '' });
      setCompiledRes(res);
      if (!res?.ok) {
        setStatusMsg({ type: 'warning', title: 'Compilation Failed', text: res?.error || 'Unable to compile SOP.' });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', title: 'Compiler Error', text: String(err?.message || err) });
    } finally {
      setCompiling(false);
    }
  };

  const handleActivate = async () => {
    if (!compiledRes?.compiledRules?.length) return;
    setCompiling(true);
    try {
      const res = await invoke('activateCompiledRules', { rules: compiledRes.compiledRules });
      if (res?.ok) {
        setStatusMsg({
          type: 'success',
          title: `Activated ${res.activatedCount} Rule(s)`,
          text: 'Rules from this Confluence SOP are now live across Jira audits and auto-triggers.',
        });
        setCompiledRes(null);
        await load();
      }
    } finally {
      setCompiling(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Scanning Jira changes governed by this policy...</Text>
        </Inline>
      </Box>
    );
  }

  if (!ctx || !ctx.ok) {
    return (
      <SectionMessage appearance="warning" title="FinGuard Policy Impact Unavailable">
        <Text>{ctx?.error || 'Unable to query governed Jira issues.'}</Text>
      </SectionMessage>
    );
  }

  const head = {
    cells: [
      { key: 'key', content: 'Jira Change' },
      { key: 'summary', content: 'Summary' },
      { key: 'status', content: 'Compliance' },
      { key: 'score', content: 'Risk Score' },
    ],
  };

  const rows = (ctx.relatedIssues || []).slice(0, 8).map((item, idx) => ({
    key: `rel-${item.issueKey || idx}`,
    cells: [
      {
        key: 'key',
        content: ctx.siteBaseUrl ? (
          <Link href={`${ctx.siteBaseUrl}/browse/${item.issueKey}`}>
            <Code>{item.issueKey}</Code>
          </Link>
        ) : (
          <Code>{item.issueKey}</Code>
        ),
      },
      {
        key: 'summary',
        content: (
          <Text>
            {item.summary && item.summary.length > 40 ? `${item.summary.slice(0, 40)}...` : item.summary}
          </Text>
        ),
      },
      { key: 'status', content: <Lozenge appearance={statusAppearance(item.complianceStatus)}>{item.complianceStatus}</Lozenge> },
      { key: 'score', content: <Text><Strong>{item.riskScore}/100</Strong></Text> },
    ],
  }));

  return (
    <Box padding="space.150">
      <Stack space="space.150">
        <Box xcss={headerCardStyle}>
          <Stack space="space.100">
            <Inline space="space.075" alignBlock="center">
              <Icon glyph="page" color="color.icon.brand" label="Policy Page" size="medium" />
              <Heading as="h4">FinGuard Policy Impact</Heading>
            </Inline>
            <Text><Strong>{ctx.pageTitle}</Strong></Text>
            <Inline space="space.100" rowSpace="space.075" shouldWrap>
              <Button appearance="primary" isDisabled={compiling} onClick={handleCompile}>
                {compiling ? 'Compiling...' : 'Compile Policy (AI)'}
              </Button>
              <Button appearance="default" onClick={() => load(contentId)}>Refresh</Button>
            </Inline>
          </Stack>
        </Box>

        {statusMsg && (
          <SectionMessage appearance={statusMsg.type} title={statusMsg.title}>
            <Text>{statusMsg.text}</Text>
          </SectionMessage>
        )}

        {compiledRes && compiledRes.ok && (
          <Box xcss={aiBannerStyle}>
            <Stack space="space.100">
              <Inline space="space.075" alignBlock="center">
                <Icon glyph="magic-wand" color="color.icon.discovery" label="Compiled" size="small" />
                <Text>
                  <Strong>
                    Compiled {compiledRes.compiledRules.length} Executable Rule(s) — Drift: {compiledRes.driftPreview?.impactedCount || 0} Jira issue(s) impacted
                  </Strong>
                </Text>
              </Inline>
              <Text>{compiledRes.policySummary}</Text>
              {compiledRes.compiledRules.map((r, i) => (
                <Text key={`byline-cr-${i}`}>• <Code>{r.code}</Code> {r.name} (+{r.penalty} pts)</Text>
              ))}
              <Button appearance="primary" isDisabled={compiling} onClick={handleActivate}>
                Activate Rules
              </Button>
            </Stack>
          </Box>
        )}

        <Inline space="space.100" rowSpace="space.100" shouldWrap grow="fill">
          <Box xcss={kpiMini.total}>
            <Stack space="space.025">
              <Text>Total</Text>
              <Heading as="h3">{ctx.totalIssues || 0}</Heading>
            </Stack>
          </Box>
          <Box xcss={kpiMini.blocked}>
            <Stack space="space.025">
              <Text>Blocked</Text>
              <Heading as="h3">{ctx.blockedCount || 0}</Heading>
            </Stack>
          </Box>
          <Box xcss={kpiMini.conditional}>
            <Stack space="space.025">
              <Text>Conditional</Text>
              <Heading as="h3">{ctx.conditionalCount || 0}</Heading>
            </Stack>
          </Box>
          <Box xcss={kpiMini.pass}>
            <Stack space="space.025">
              <Text>Pass</Text>
              <Heading as="h3">{ctx.passCount || 0}</Heading>
            </Stack>
          </Box>
        </Inline>

        {rows.length > 0 ? (
          <DynamicTable head={head} rows={rows} />
        ) : (
          <Text>No active Jira changes referencing this policy space yet.</Text>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ConfluenceBylineApp />
  </React.StrictMode>
);
