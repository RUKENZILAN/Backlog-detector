import { describe, expect, it } from 'vitest';
import { DEMO_TICKETS, demoConnector } from '../src/connectors/demo.ts';
import { analyze } from '../src/core/analyze.ts';
import { createMasker } from '../src/core/mask.ts';
import { FeedbackStore } from '../src/core/feedback.ts';
import { Service } from '../src/core/service.ts';
import { batches, type Judge } from '../src/core/llm.ts';
import { vagueCriteria } from '../src/core/rules.ts';
import type { Ticket } from '../src/core/types.ts';

const ids = (f: { rule: string; ticketKey: string; otherKey?: string }) => [f.rule, f.ticketKey, f.otherKey].filter(Boolean).join(' ');
const service = (judge?: Judge) => {
  const connector = demoConnector();
  const store = new FeedbackStore();
  return { connector, store, svc: new Service({ connector, store, judge, threshold: 0.65 }) };
};

describe('kurallar', () => {
  it('demo verisindeki kasıtlı sorunları bulur', async () => {
    const found = (await analyze(DEMO_TICKETS)).findings.filter((f) => f.confidence >= 0.65).map(ids);
    expect(found).toEqual(expect.arrayContaining([
      'celiski PAY-101 PAY-102', 'olculemez-ac PAY-103', 'olculemez-ac PAY-111', 'olculemez-ac PAY-112',
      'eksik-bagimlilik PAY-104 PAY-110', 'eksik-bagimlilik PAY-106 PAY-111', 'onceki-sprint PAY-105 PAY-090',
    ]));
    expect(found).toHaveLength(7);
  });
  it('sayı içeren kriteri belirsiz saymaz; İ ve ek almış kelimeleri tanır', () => {
    const base = DEMO_TICKETS[0]!;
    const run = (c: string) => vagueCriteria([{ ...base, acceptanceCriteria: [c] }]);
    expect(run('Sayfa hızlı açılır: p95 < 2 sn')).toHaveLength(0);
    expect(run('İYİLEŞTİRİLMELİ')).toHaveLength(1);
    expect(run('Fastify sunucusu kurulur')).toHaveLength(0);
  });
});

describe('maskeleme', () => {
  it('hassas alanları gizler, geri açar ve süreleri bozmaz', () => {
    const m = createMasker(['Acme Bank']);
    const raw = 'Acme Bank, a@b.com, 0532 111 22 33, parola: gizli123, 30 dakika';
    const masked = m.mask(raw);
    for (const s of ['Acme', 'a@b.com', '0532', 'gizli123']) expect(masked).not.toContain(s);
    expect(masked).toContain('30 dakika');
    expect(m.unmask(masked)).toBe(raw);
  });
});

describe('LLM katmanı', () => {
  it('maskeli veri gönderir ve uydurma alıntıyı atar', async () => {
    let sent = '';
    const judge: Judge = async (_s, user) => {
      sent = user;
      const base = { rule: 'olculemez-ac' as const, otherKey: null, confidence: 0.9, problem: 'p', suggestion: 's' };
      return { findings: [
        { ...base, ticketKey: 'PAY-106', evidence: [{ key: 'PAY-106', quote: 'Sorumlu: [EMAIL_1]' }] },
        { ...base, ticketKey: 'PAY-105', evidence: [{ key: 'PAY-105', quote: 'böyle bir cümle yok' }] },
        { ...base, ticketKey: 'PAY-999', evidence: [{ key: 'PAY-999', quote: 'x' }] },
      ] };
    };
    const { findings, llm } = await analyze(DEMO_TICKETS, { judge });
    expect(sent).not.toContain('ayse.demir');
    expect(llm!.dropped).toBe(2);
    expect(findings.find((f) => f.ticketKey === 'PAY-106' && f.source === 'llm')!.evidence[0]!.quote).toContain('ayse.demir@ornek.com');
  });
  it('model hatasında sezgisel sonuçlarla devam eder', async () => {
    const { svc } = service(async () => { throw new Error('kota'); });
    await svc.scan();
    expect(svc.report()!.findings).toHaveLength(7);
    expect(svc.report()!.warnings[0]).toContain('kota');
  });
  it('büyük backlogu partilere böler ve her açık ticketı kapsar', () => {
    const many: Ticket[] = Array.from({ length: 200 }, (_, i) => ({ ...DEMO_TICKETS[i % 9]!, key: `X-${i}` }));
    const covered = new Set(batches(many).flat().map((t) => t.key));
    expect(covered.size).toBe(200);
  });
});

describe('onay akışı ve gürültü kontrolü', () => {
  it('yalnızca onayla ve bir kez yorum yazar', async () => {
    const { svc, connector } = service();
    await svc.scan();
    expect(connector.comments).toHaveLength(0);
    const f = svc.report()!.findings[0]!;
    const results = await Promise.allSettled([svc.approve(f.id), svc.approve(f.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(connector.comments).toHaveLength(1);
    await expect(svc.reject(f.id)).rejects.toThrow();
  });
  it('reddedilen bulgu yeniden taramada gelmez', async () => {
    const { svc } = service();
    await svc.scan();
    const f = svc.report()!.findings[0]!;
    await svc.reject(f.id);
    await svc.scan();
    expect(svc.report()!.findings.map((x) => x.id)).not.toContain(f.id);
  });
  it('sık reddedilen kural susar, elle açılabilir', async () => {
    const store = new FeedbackStore();
    for (let i = 0; i < 5; i++) await store.record({ id: `${i}`, rule: 'celiski' } as never, 'rejected');
    const muted = () => store.ruleStats().find((r) => r.rule === 'celiski')!.muted;
    expect(muted()).toBe(true);
    await store.setMuted('celiski', false);
    expect(muted()).toBe(false);
  });
});
