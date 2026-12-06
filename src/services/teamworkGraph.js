import api from '@forge/api';
import { fetchCurrentJiraUser } from './atlassianData.js';

async function runTwgGraphQL(userClient, query, variables, operationName) {
  const res = await userClient.requestTeamworkGraph(query, variables, operationName);
  const status = res?.status ?? 'unknown';
  const ok = Boolean(res?.ok);
  const rawText = typeof res?.text === 'function' ? await res.text() : JSON.stringify(res || {});
  let parsed = null;
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    parsed = { parseError: rawText.slice(0, 200) };
  }
  return { status, ok, parsed, rawText: rawText.slice(0, 250) };
}

/**
 * Query Atlassian Teamwork Graph via api.asUser().requestTeamworkGraph()
 * using isolated, schema-safe GraphQL probes so partial field/scope limits never fail the request.
 *
 * @param {object|null} [normalizedIssue=null] - Optional normalized Jira issue for enrichment.
 * @returns {Promise<object>} Teamwork Graph enrichment payload with live telemetry.
 */
export async function queryTeamworkGraphContext(normalizedIssue = null) {
  const diagnostics = [];
  let viewerName = '';
  let viewerAccountId = '';
  let source = 'local-fallback';
  let assignedWorkItemsCount = null;
  let teamsCount = 0;

  const baseTeams = new Set();
  if (normalizedIssue?.components?.length) {
    for (const comp of normalizedIssue.components) baseTeams.add(comp);
  }
  if (normalizedIssue?.labels?.length) {
    for (const lbl of normalizedIssue.labels.slice(0, 3)) baseTeams.add(`tag:${lbl}`);
  }

  try {
    const me = await fetchCurrentJiraUser();
    viewerName = me.displayName || '';
    viewerAccountId = me.accountId || '';

    const userClient = api.asUser();
    if (typeof userClient.requestTeamworkGraph !== 'function') {
      diagnostics.push('api.asUser().requestTeamworkGraph is unavailable in current @forge/api runtime.');
    } else {
      // 1. Gateway liveness probe via curated echo field
      const echoProbe = await runTwgGraphQL(
        userClient,
        `query FinGuard_GatewayEcho($msg: String!) { __typename echo(myString: $msg) }`,
        { msg: 'FinGuard-TWG-Active' },
        'FinGuard_GatewayEcho'
      );
      const echoData = echoProbe.parsed?.data || {};
      const echoErrs = Array.isArray(echoProbe.parsed?.errors) ? echoProbe.parsed.errors : [];
      diagnostics.push(`TWG Gateway HTTP ${echoProbe.status} (ok=${echoProbe.ok})`);
      if (echoData.echo) {
        diagnostics.push(`Gateway echo verified: ${echoData.echo}`);
      } else if (echoErrs.length > 0) {
        diagnostics.push(`Gateway echo note: ${echoErrs.map((e) => e.message).join(' | ').slice(0, 180)}`);
      }

      if (echoProbe.ok && (echoData.echo || echoData.__typename)) {
        source = 'teamwork-graph-live';
      }

      // 2. Query Teamwork Graph user teams & assigned Jira items if accountId is available
      if (viewerAccountId) {
        const userAri = `ari:cloud:identity::user/${viewerAccountId}`;
        try {
          const teamProbe = await runTwgGraphQL(
            userClient,
            `query FinGuard_UserTeams($userId: ID!) { atlassianUserInTeams(userId: $userId, first: 10) { edges { node { __typename } } } }`,
            { userId: userAri },
            'FinGuard_UserTeams'
          );
          const teamEdges = teamProbe.parsed?.data?.atlassianUserInTeams?.edges;
          if (Array.isArray(teamEdges)) {
            teamsCount = teamEdges.length;
            diagnostics.push(`Teamwork Graph user teams resolved: ${teamsCount}`);
            if (teamsCount > 0) baseTeams.add(`AtlassianTeams(${teamsCount})`);
          } else if (teamProbe.parsed?.errors?.length) {
            diagnostics.push(`Teams query note: ${teamProbe.parsed.errors[0]?.message?.slice(0, 160)}`);
          }
        } catch (teamErr) {
          diagnostics.push(`Teams query skipped: ${teamErr?.message || teamErr}`);
        }

        try {
          const workProbe = await runTwgGraphQL(
            userClient,
            `query FinGuard_AssignedWork($userId: ID!) { atlassianUserAssignedJiraWorkItems(userId: $userId, first: 15) { edges { node { __typename } } } }`,
            { userId: userAri },
            'FinGuard_AssignedWork'
          );
          const workEdges = workProbe.parsed?.data?.atlassianUserAssignedJiraWorkItems?.edges;
          if (Array.isArray(workEdges)) {
            assignedWorkItemsCount = workEdges.length;
            diagnostics.push(`Teamwork Graph active reviewer workload: ${assignedWorkItemsCount} Jira item(s)`);
          } else if (workProbe.parsed?.errors?.length) {
            diagnostics.push(`Workload query note: ${workProbe.parsed.errors[0]?.message?.slice(0, 160)}`);
          }
        } catch (workErr) {
          diagnostics.push(`Workload query skipped: ${workErr?.message || workErr}`);
        }
      }
    }
  } catch (err) {
    diagnostics.push(`Teamwork Graph call fallback: ${err?.message || String(err)}`);
    source = 'teamwork-graph-fallback';
  }

  const collaborators = new Set();
  if (viewerName) collaborators.add(viewerName);
  if (normalizedIssue?.assignee && normalizedIssue.assignee !== 'Unassigned') collaborators.add(normalizedIssue.assignee);
  if (normalizedIssue?.reporter && normalizedIssue.reporter !== 'Unknown') collaborators.add(normalizedIssue.reporter);

  return {
    source,
    viewerName: viewerName || normalizedIssue?.reporter || 'Current Reviewer',
    viewerAccountId: viewerAccountId || 'unavailable',
    impactedTeams: Array.from(baseTeams),
    teamsCount,
    assignedWorkItemsCount,
    collaborators: Array.from(collaborators),
    collaboratorsCount: Math.max(1, collaborators.size),
    relatedProjectsCount: normalizedIssue ? 1 : 0,
    diagnostics,
    note:
      source === 'teamwork-graph-live'
        ? 'Live connection verified via Atlassian Teamwork Graph (/graphql/twg).'
        : 'Operating in resilient fallback mode; see Teamwork Graph diagnostics below.',
  };
}
