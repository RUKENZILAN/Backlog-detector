import type { Connector, Finding, Rule, Ticket } from './types.ts';
import { analyze } from './analyze.ts';
import type { Judge } from './llm.ts';
import type { FeedbackStore } from './feedback.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export const commentBody = (f: Finding, suggestion: string) =>
  [`[Backlog Dedektörü] ${f.rule} · risk ${f.risk}/100`, f.problem, `Öneri: ${suggestion}`,
    ...(f.otherKey ? [`İlgili: ${f.otherKey}`] : [])].join('\n');

export class Service {
  private tickets = new Map<string, Ticket>();
  private last?: { findings: Finding[]; at: string; counts: Record<string, number>; warnings: string[] };
  private running?: Promise<void>;
  private sending = new Set<string>();
  private deps: { connector: Connector; store: FeedbackStore; judge?: Judge; maskTerms?: string[]; threshold: number };

  constructor(deps: Service['deps']) { this.deps = deps; }

  /** Aynı anda gelen istekler tek taramayı paylaşır. */
  scan(): Promise<void> {
    this.running ??= this.doScan().finally(() => { this.running = undefined; });
    return this.running;
  }

  private async doScan() {
    const { connector, judge, maskTerms } = this.deps;
    const tickets = await connector.fetchTickets();
    const { findings, llm } = await analyze(tickets, { judge, maskTerms });
    this.tickets = new Map(tickets.map((t) => [t.key, t]));
    const count = (b: string) => tickets.filter((t) => t.bucket === b).length;
    this.last = {
      findings, at: new Date().toISOString(),
      counts: { active: count('active'), backlog: count('backlog'), previous: count('previous'), masked: llm?.masked ?? 0, dropped: llm?.dropped ?? 0 },
      warnings: (llm?.errors ?? []).map((e) => `LLM katmanı çalışmadı, yalnızca sezgisel kurallar kullanıldı: ${e}`),
    };
  }

  report() {
    if (!this.last) return null;
    const { store, threshold, connector, judge } = this.deps;
    const rules = store.ruleStats();
    const muted = new Set(rules.filter((r) => r.muted).map((r) => r.rule));
    const hidden = { belowThreshold: 0, muted: 0, rejected: 0 };
    const findings = this.last.findings.flatMap((f) => {
      const decision = store.decisionFor(f.id);
      if (decision === 'rejected') { hidden.rejected++; return []; }
      if (!decision && muted.has(f.rule)) { hidden.muted++; return []; }
      if (!decision && f.confidence < threshold) { hidden.belowThreshold++; return []; }
      const t = this.tickets.get(f.ticketKey)!;
      return [{ ...f, approved: decision === 'approved', title: t.title, url: t.url }];
    });
    return { source: connector.name, llm: !!judge, threshold, scannedAt: this.last.at, counts: this.last.counts, warnings: this.last.warnings, rules, hidden, findings };
  }

  private find(id: string) {
    const f = this.last?.findings.find((x) => x.id === id);
    if (!f) throw new HttpError(404, 'Bulgu güncel taramada yok. Yeniden tarayın.');
    return f;
  }

  /** Ticket'a yazan tek yol budur ve yalnızca PO onayıyla çağrılır. */
  async approve(id: string, suggestion?: string) {
    const f = this.find(id);
    if (this.deps.store.decisionFor(id) === 'approved' || this.sending.has(id)) throw new HttpError(409, 'Bu bulgu zaten gönderildi.');
    this.sending.add(id);
    try {
      const text = (suggestion ?? f.suggestion).replace(/\s+/g, ' ').trim().slice(0, 500);
      if (!text) throw new HttpError(400, 'Öneri boş olamaz.');
      await this.deps.connector.addComment(this.tickets.get(f.ticketKey)!, commentBody(f, text));
      await this.deps.store.record(f, 'approved');
    } finally {
      this.sending.delete(id);
    }
  }

  async reject(id: string) {
    if (this.deps.store.decisionFor(id) === 'approved' || this.sending.has(id)) throw new HttpError(409, 'Gönderilmiş bulgu reddedilemez.');
    await this.deps.store.record(this.find(id), 'rejected');
  }

  setMuted(rule: Rule, muted: boolean) { return this.deps.store.setMuted(rule, muted); }
}
