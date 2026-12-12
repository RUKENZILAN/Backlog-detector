import { createHash } from 'node:crypto';
import type { Candidate, Finding, Rule, Ticket } from './types.ts';
import { fullText } from './text.ts';
import { runRules } from './rules.ts';
import { runLlm, type Judge } from './llm.ts';

const SEVERITY: Record<Rule, number> = { celiski: 80, 'eksik-bagimlilik': 70, 'onceki-sprint': 60, 'olculemez-ac': 50 };

export function riskScore(c: Candidate, byKey: Map<string, Ticket>): number {
  const involved = [c.ticketKey, c.otherKey].flatMap((k) => (k && byKey.get(k)) || []);
  const active = involved.some((t) => t.bucket === 'active');
  const priority = Math.min(...involved.map((t) => t.priority));
  const big = involved.some((t) => (t.points ?? 0) >= 8);
  const score = SEVERITY[c.rule] * c.confidence * (active ? 1.2 : 0.8) + (priority === 1 ? 10 : priority === 2 ? 5 : 0) + (big ? 5 : 0);
  return Math.round(Math.max(0, Math.min(100, score)));
}

const pairKey = (c: Candidate) => `${c.rule}|${[c.ticketKey, c.otherKey ?? ''].sort().join('|')}`;

/** Kimlik ticket metnine bağlıdır: metin değişmedikçe reddedilen bulgu geri gelmez. */
function findingId(c: Candidate, byKey: Map<string, Ticket>): string {
  const content = [c.ticketKey, c.otherKey].filter(Boolean).sort().map((k) => fullText(byKey.get(k!)!)).join('\u0000');
  return createHash('sha256').update(`${pairKey(c)}\u0000${content}`).digest('hex').slice(0, 16);
}

/** Aynı kural + ticket çifti için tek bulgu üretir. */
export function merge(rules: Candidate[], llm: Candidate[], reviewed: Set<string>[]): Candidate[] {
  const map = new Map<string, Candidate>();
  for (const c of rules) {
    const seen = reviewed.some((s) => s.has(c.ticketKey) && (!c.otherKey || s.has(c.otherKey)));
    const fuzzy = c.rule === 'celiski' || c.rule === 'onceki-sprint';
    // LLM iki ticketı görüp onaylamadıysa sezgisel tahminin güveni düşer.
    map.set(pairKey(c), seen && fuzzy ? { ...c, confidence: c.confidence * 0.75 } : c);
  }
  for (const c of llm) {
    const key = pairKey(c);
    const prev = map.get(key);
    if (!prev) map.set(key, c);
    else {
      const original = rules.find((r) => pairKey(r) === key);
      map.set(key, { ...c, confidence: Math.max(c.confidence, original?.confidence ?? prev.confidence), source: original ? 'kural+llm' : 'llm' });
    }
  }
  return [...map.values()];
}

export async function analyze(tickets: Ticket[], opts: { judge?: Judge; maskTerms?: string[] } = {}) {
  const rules = runRules(tickets);
  const llm = opts.judge ? await runLlm(tickets, opts.judge, opts.maskTerms ?? []) : undefined;
  const byKey = new Map(tickets.map((t) => [t.key, t]));
  const findings: Finding[] = merge(rules, llm?.candidates ?? [], llm?.reviewed ?? [])
    .map((c) => ({ ...c, id: findingId(c, byKey), risk: riskScore(c, byKey) }))
    .sort((a, b) => b.risk - a.risk);
  return { findings, llm: llm && { errors: llm.errors, dropped: llm.dropped, masked: llm.masked } };
}
