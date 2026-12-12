import type { Connector, Ticket } from '../core/types.ts';
import { dedupe, request, splitDescription } from './common.ts';

export const LINEAR_QUERIES = {
  cycles: `query Cycles($teamId: String!) {
    team(id: $teamId) { activeCycle { id } cycles(filter: { isPrevious: { eq: true } }, first: 1) { nodes { id } } }
  }`,
  issues: `query Issues($filter: IssueFilter, $after: String) {
    issues(filter: $filter, first: 50, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id identifier title description priority estimate url
        state { type }
        labels(first: 10) { nodes { name } }
        relations(first: 20) { nodes { type relatedIssue { identifier } } }
        inverseRelations(first: 20) { nodes { type issue { identifier } } }
      }
    }
  }`,
  comment: `mutation Comment($input: CommentCreateInput!) { commentCreate(input: $input) { success } }`,
};

export function linearTicket(n: any, bucket: Ticket['bucket']): Ticket {
  const split = splitDescription(n.description ?? '');
  const out = (n.relations?.nodes ?? []).map((r: any) => ({
    key: r.relatedIssue.identifier,
    type: r.type === 'blocks' ? 'blocks' : r.type === 'duplicate' ? 'duplicates' : 'relates',
  }));
  const inbound = (n.inverseRelations?.nodes ?? []).map((r: any) => ({
    key: r.issue.identifier,
    type: r.type === 'blocks' ? 'blocked_by' : r.type === 'duplicate' ? 'duplicates' : 'relates',
  }));
  return {
    id: n.id, key: n.identifier, title: n.title, ...split,
    type: n.labels?.nodes.some((l: any) => /bug|hata/i.test(l.name)) ? 'Bug' : 'Issue',
    done: ['completed', 'canceled', 'duplicate'].includes(n.state?.type),
    priority: n.priority || 3, points: n.estimate ?? undefined,
    bucket, links: [...out, ...inbound], url: n.url,
  };
}

export function linearConnector(cfg: { apiKey: string; teamId: string }): Connector {
  async function gql<T>(query: string, variables: unknown): Promise<T> {
    const res = await request<{ data?: T; errors?: { message: string }[] }>('https://api.linear.app/graphql', {
      method: 'POST', headers: { Authorization: cfg.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    }, 'Linear');
    if (res.errors?.length || !res.data) throw new Error(`Linear: ${res.errors?.[0]?.message ?? 'boş yanıt'}`);
    return res.data;
  }

  async function issues(filter: Record<string, unknown>, bucket: Ticket['bucket']) {
    const out: Ticket[] = [];
    let after: string | null = null;
    do {
      const data: any = await gql(LINEAR_QUERIES.issues, { filter: { team: { id: { eq: cfg.teamId } }, ...filter }, after });
      out.push(...data.issues.nodes.map((n: any) => linearTicket(n, bucket)));
      after = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null;
    } while (after && out.length < 200);
    return out;
  }

  return {
    name: 'linear',
    async fetchTickets() {
      const { team } = await gql<any>(LINEAR_QUERIES.cycles, { teamId: cfg.teamId });
      const byCycle = (id: string | undefined, bucket: Ticket['bucket']) => (id ? issues({ cycle: { id: { eq: id } } }, bucket) : Promise.resolve([]));
      const [a, b, p] = await Promise.all([
        byCycle(team.activeCycle?.id, 'active'),
        issues({ cycle: { null: true }, state: { type: { nin: ['completed', 'canceled', 'duplicate'] } } }, 'backlog'),
        byCycle(team.cycles.nodes[0]?.id, 'previous'),
      ]);
      return dedupe([...a, ...b, ...p]);
    },
    async addComment(ticket, body) {
      const data = await gql<any>(LINEAR_QUERIES.comment, { input: { issueId: ticket.id, body: body.replaceAll('\n', '\n\n') } });
      if (!data.commentCreate.success) throw new Error('Linear yorumu kaydetmedi.');
    },
  };
}
