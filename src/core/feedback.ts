import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { RULES, type Finding, type Rule } from './types.ts';

export interface Decision { id: string; rule: Rule; decision: 'approved' | 'rejected'; at: string }
export interface State { decisions: Decision[]; overrides: Partial<Record<Rule, boolean>>; resetAt: Partial<Record<Rule, string>> }

/** Diske yalnızca bulgu kimliği ve karar yazılır; ticket metni saklanmaz. */
export class FeedbackStore {
  state: State = { decisions: [], overrides: {}, resetAt: {} };
  private queue: Promise<unknown> = Promise.resolve();
  private path?: string;
  constructor(path?: string) { this.path = path; }

  async load() {
    if (!this.path) return this;
    try {
      this.state = { ...this.state, ...JSON.parse(await readFile(this.path, 'utf8')) };
    } catch (e) {
      // Bozuk dosyayı sessizce sıfırlamak, gönderilmiş yorumların tekrarlanmasına yol açar.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    return this;
  }

  private save() {
    const path = this.path;
    if (!path) return Promise.resolve();
    const next = this.queue.then(async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.tmp`, JSON.stringify(this.state, null, 2));
      await rename(`${path}.tmp`, path);
    });
    this.queue = next.catch(() => {});
    return next;
  }

  decisionFor = (id: string) => this.state.decisions.find((d) => d.id === id)?.decision;

  async record(f: Finding, decision: Decision['decision']) {
    this.state.decisions = this.state.decisions.filter((d) => d.id !== f.id);
    this.state.decisions.push({ id: f.id, rule: f.rule, decision, at: new Date().toISOString() });
    await this.save();
  }

  async setMuted(rule: Rule, muted: boolean) {
    this.state.overrides[rule] = muted;
    if (!muted) this.state.resetAt[rule] = new Date().toISOString();
    await this.save();
  }

  /** En az 5 karardan sonra onay oranı %30'un altındaysa kural kendiliğinden susar. */
  ruleStats() {
    return RULES.map((rule) => {
      const since = this.state.resetAt[rule] ?? '';
      const list = this.state.decisions.filter((d) => d.rule === rule && d.at > since);
      const approved = list.filter((d) => d.decision === 'approved').length;
      const auto = list.length >= 5 && approved / list.length < 0.3;
      const override = this.state.overrides[rule];
      // Elle açılan kural, açıldıktan sonraki kararlarla yeniden susabilir.
      const muted = override === true || auto;
      return { rule, approved, rejected: list.length - approved, muted, reason: muted ? (override ? 'elle' : 'otomatik') : null };
    });
  }
}
