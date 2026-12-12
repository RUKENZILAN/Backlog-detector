import { existsSync, readFileSync } from 'node:fs';
import { buildSchema, coerceInputValue, type GraphQLInputType } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { claudeJudge } from '../src/core/llm.ts';
import { linearConnector } from '../src/connectors/linear.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('dış API sözleşmeleri (sahte ağ)', () => {
  it('Claude isteği yapılandırılmış çıktı ister ve yanıtı ayrıştırır', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'test');
    let body: any;
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return Response.json({ id: 'm', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn',
        content: [{ type: 'text', text: '{"findings":[]}' }], usage: { input_tokens: 1, output_tokens: 1 } });
    });
    expect(await claudeJudge('claude-sonnet-5-5')('s', 'u')).toEqual({ findings: [] });
    expect(body.output_config.format.type).toBe('json_schema');
  });

  const schemaPath = process.env.LINEAR_SCHEMA;
  it.skipIf(!schemaPath || !existsSync(schemaPath))('Linear filtre değişkenleri resmi şemaya uyar', async () => {
    const schema = buildSchema(readFileSync(schemaPath!, 'utf8'));
    const filters: unknown[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { query, variables } = JSON.parse(init.body as string);
      if (query.startsWith('query Cycles')) return Response.json({ data: { team: { activeCycle: { id: 'a' }, cycles: { nodes: [{ id: 'p' }] } } } });
      filters.push(variables.filter);
      return Response.json({ data: { issues: { pageInfo: { hasNextPage: false }, nodes: [] } } });
    });
    await linearConnector({ apiKey: 'k', teamId: 't' }).fetchTickets();
    const type = schema.getType('IssueFilter') as GraphQLInputType;
    expect(filters).toHaveLength(3);
    for (const f of filters) expect(() => coerceInputValue(f, type)).not.toThrow();
  });
});
