import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { buildSchema, parse, validate } from 'graphql';
import { LINEAR_QUERIES, linearTicket } from '../src/connectors/linear.ts';
import { jiraConnector } from '../src/connectors/jira.ts';
import { splitDescription } from '../src/connectors/common.ts';
import { createApp } from '../src/server/app.ts';
import { Service } from '../src/core/service.ts';
import { FeedbackStore } from '../src/core/feedback.ts';
import { demoConnector } from '../src/connectors/demo.ts';

const realFetch = globalThis.fetch;
afterEach(() => vi.unstubAllGlobals());

describe('Linear', () => {
  const schema = process.env.LINEAR_SCHEMA;
  it.skipIf(!schema || !existsSync(schema))('sorgular resmi şemaya uyar', () => {
    const s = buildSchema(readFileSync(schema!, 'utf8'));
    for (const q of Object.values(LINEAR_QUERIES)) expect(validate(s, parse(q))).toEqual([]);
  });
  it('engelleyen ilişkiyi doğru yöne çevirir', () => {
    const t = linearTicket({ id: '1', identifier: 'A-2', title: 't', state: { type: 'started' },
      inverseRelations: { nodes: [{ type: 'blocks', issue: { identifier: 'A-1' } }] } }, 'active');
    expect(t.links).toEqual([{ type: 'blocked_by', key: 'A-1' }]);
  });
});

describe('Jira', () => {
  it('sayfalar, son sprinti seçer, AC ayırır ve ADF yorum yazar', async () => {
    const calls: { url: string; body?: any }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ url, body });
      if (url.includes('state=active')) return Response.json({ isLast: true, values: [{ id: 3 }] });
      if (url.includes('state=closed')) return Response.json({ isLast: true, values: [{ id: 1, completeDate: '2026-01-01' }, { id: 2, completeDate: '2026-02-01' }] });
      if (url.endsWith('/comment')) return Response.json({ id: '1' }, { status: 201 });
      if (body.jql.includes('sprint in (3)')) {
        const issue = (key: string) => ({ id: key, key, fields: { summary: key, status: { statusCategory: { key: 'new' } },
          description: { type: 'doc', content: [
            { type: 'heading', content: [{ type: 'text', text: 'Kabul Kriterleri' }] },
            { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '2 sn' }] }] }] },
          ] } } });
        return Response.json(body.nextPageToken ? { issues: [issue('A-2')] } : { issues: [issue('A-1')], nextPageToken: 'n' });
      }
      return Response.json({ issues: [] });
    });
    const jira = jiraConnector({ baseUrl: 'https://x.atlassian.net', email: 'e', token: 't', project: 'AB', boardId: '7' });
    const tickets = await jira.fetchTickets();
    expect(tickets.map((t) => t.key)).toEqual(['A-1', 'A-2']);
    expect(tickets[0]!.acceptanceCriteria).toEqual(['2 sn']);
    expect(calls.some((c) => c.body?.jql.endsWith('sprint = 2'))).toBe(true);
    await jira.addComment(tickets[0]!, 'a\nb');
    expect(calls.at(-1)!.body.body.content).toHaveLength(2);
  });
  it('markdown AC bölümünü ayırır', () => {
    expect(splitDescription('Metin\n**Acceptance Criteria:**\n- [ ] bir\n2. iki\n## Notlar\nson'))
      .toEqual({ description: 'Metin\n## Notlar\nson', acceptanceCriteria: ['bir', 'iki'] });
    expect(splitDescription('AC adaptörü eklenecek').acceptanceCriteria).toEqual([]);
  });
});

describe('API güvenliği', () => {
  const start = async (token?: string) => {
    const svc = new Service({ connector: demoConnector(), store: new FeedbackStore(), threshold: 0.65 });
    const server = createApp(svc, { token }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    return { server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/api` };
  };
  it('form gönderimini ve yabancı Origin isteğini reddeder', async () => {
    const { server, url } = await start();
    expect((await realFetch(`${url}/report`)).status).toBe(200);
    expect((await realFetch(`${url}/scan`, { method: 'POST' })).status).toBe(403);
    const evil = await realFetch(`${url}/scan`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json', origin: 'https://evil.example' } });
    expect(evil.status).toBe(403);
    expect((await realFetch(`${url}/findings/yok/approve`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(404);
    server.close();
  });
  it('token tanımlıysa zorunlu tutar', async () => {
    const { server, url } = await start('s3cret');
    expect((await realFetch(`${url}/report`)).status).toBe(401);
    expect((await realFetch(`${url}/report`, { headers: { authorization: 'Bearer s3cret' } })).status).toBe(200);
    server.close();
  });
});
