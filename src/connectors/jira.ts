import type { Connector, LinkType, Ticket } from '../core/types.ts';
import { dedupe, request, splitDescription } from './common.ts';

export interface JiraConfig {
  baseUrl: string; email: string; token: string; project: string; boardId: string;
  acField?: string; pointsField?: string;
}

export function adfToText(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'mention') return '@kişi';
  if (node.type === 'inlineCard') return node.attrs?.url ?? '';
  const inner = (node.content ?? []).map(adfToText).join('');
  if (node.type === 'heading') return `## ${inner}\n`;
  if (node.type === 'paragraph' || node.type === 'codeBlock') return `${inner}\n`;
  if (node.type === 'tableCell' || node.type === 'tableHeader') return `${inner.trim()} | `;
  if (node.type === 'tableRow') return `${inner}\n`;
  return inner;
}

export function toLinks(issuelinks: any[] = []): Ticket['links'] {
  return issuelinks.flatMap((l) => {
    const name = String(l.type?.name ?? '').toLowerCase();
    const other = l.outwardIssue ?? l.inwardIssue;
    if (!other?.key) return [];
    let type: LinkType = 'relates';
    if (name.includes('block')) type = l.outwardIssue ? 'blocks' : 'blocked_by';
    else if (name.includes('duplicate')) type = 'duplicates';
    return [{ type, key: other.key as string }];
  });
}

const PRIORITY: Record<string, number> = { highest: 1, high: 2, medium: 3, low: 4, lowest: 4 };

export function jiraConnector(cfg: JiraConfig): Connector {
  const base = cfg.baseUrl.replace(/\/$/, '');
  if (!base.startsWith('https://')) throw new Error('JIRA_BASE_URL https ile başlamalı.');
  if (!/^[A-Za-z][A-Za-z0-9_]+$/.test(cfg.project) || !/^\d+$/.test(cfg.boardId)) throw new Error('JIRA_PROJECT veya JIRA_BOARD_ID geçersiz.');
  const headers = {
    Authorization: `Basic ${Buffer.from(`${cfg.email}:${cfg.token}`).toString('base64')}`,
    Accept: 'application/json', 'Content-Type': 'application/json',
  };
  const call = <T>(path: string, body?: unknown) =>
    request<T>(`${base}${path}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined }, 'Jira');

  const fields = ['summary', 'description', 'issuetype', 'status', 'priority', 'issuelinks', cfg.acField, cfg.pointsField].filter(Boolean);

  async function search(jql: string, bucket: Ticket['bucket'], limit: number): Promise<Ticket[]> {
    const out: Ticket[] = [];
    let nextPageToken: string | undefined;
    do {
      const page = await call<{ issues: any[]; nextPageToken?: string }>('/rest/api/3/search/jql', { jql, fields, maxResults: 100, nextPageToken });
      for (const i of page.issues) {
        const f = i.fields;
        const split = splitDescription(adfToText(f.description));
        const custom = cfg.acField ? adfToText(f[cfg.acField]).split('\n').map((s) => s.replace(/^[-*•]\s*/, '').trim()).filter(Boolean) : [];
        out.push({
          id: i.id, key: i.key, title: f.summary ?? '', description: split.description,
          acceptanceCriteria: [...custom, ...split.acceptanceCriteria],
          type: f.issuetype?.name ?? 'Issue', done: f.status?.statusCategory?.key === 'done',
          priority: PRIORITY[String(f.priority?.name ?? '').toLowerCase()] ?? 3,
          points: cfg.pointsField ? (f[cfg.pointsField] ?? undefined) : undefined,
          bucket, links: toLinks(f.issuelinks), url: `${base}/browse/${i.key}`,
        });
      }
      nextPageToken = page.nextPageToken;
    } while (nextPageToken && out.length < limit);
    return out.slice(0, limit);
  }

  async function sprints(state: 'active' | 'closed') {
    const all: { id: number; completeDate?: string; endDate?: string; originBoardId?: number }[] = [];
    for (let startAt = 0; ; ) {
      const page = await call<{ values: typeof all; isLast: boolean }>(`/rest/agile/1.0/board/${cfg.boardId}/sprint?state=${state}&startAt=${startAt}&maxResults=50`);
      all.push(...page.values);
      startAt += page.values.length;
      if (page.isLast || !page.values.length) break;
    }
    // Panoda görünen ama başka panoya ait sprintleri dışarıda bırak.
    return all.filter((s) => !s.originBoardId || String(s.originBoardId) === cfg.boardId);
  }

  return {
    name: 'jira',
    async fetchTickets() {
      const [active, closed] = await Promise.all([sprints('active'), sprints('closed')]);
      const when = (s: { completeDate?: string; endDate?: string }) => Date.parse(s.completeDate ?? s.endDate ?? '') || 0;
      const previous = closed.sort((a, b) => when(b) - when(a))[0];
      const scope = `project = "${cfg.project}"`;
      const [a, b, p] = await Promise.all([
        active.length ? search(`${scope} AND sprint in (${active.map((s) => Number(s.id)).join(',')})`, 'active', 200) : [],
        search(`${scope} AND sprint is EMPTY AND statusCategory != Done ORDER BY rank`, 'backlog', 200),
        previous ? search(`${scope} AND sprint = ${Number(previous.id)}`, 'previous', 200) : [],
      ]);
      return dedupe([...a, ...b, ...p]);
    },
    async addComment(ticket, body) {
      const content = body.split('\n').map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] }));
      await call(`/rest/api/3/issue/${encodeURIComponent(ticket.key)}/comment`, { body: { type: 'doc', version: 1, content } });
    },
  };
}
