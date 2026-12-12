import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Service } from '../src/core/service.ts';
import type { Rule } from '../src/core/types.ts';
import './style.css';

type Report = NonNullable<ReturnType<Service['report']>>;
type Item = Report['findings'][number];

const NAMES: Record<Rule, string> = {
  celiski: 'Çelişen gereksinim', 'olculemez-ac': 'Ölçülemeyen kabul kriteri',
  'eksik-bagimlilik': 'Eksik bağımlılık', 'onceki-sprint': 'Önceki sprintle örtüşme',
};

let token = sessionStorage.getItem('token') ?? '';
async function api(path: string, body?: unknown): Promise<Report> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) {
    const next = window.prompt('Erişim anahtarı (APP_TOKEN)');
    if (next) { token = next; sessionStorage.setItem('token', next); return api(path, body); }
  }
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error);
  return data;
}

function Card({ f, busy, act }: { f: Item; busy: boolean; act: (p: string, b: unknown) => void }) {
  const [text, setText] = useState(f.suggestion);
  const level = f.risk >= 70 ? 'high' : f.risk >= 45 ? 'mid' : 'low';
  return (
    <article className={`card ${level}`}>
      <div className="risk" aria-label={`Risk ${f.risk}`}><b>{f.risk}</b><span>risk</span></div>
      <div className="body">
        <header>
          <span className="keys">
            {f.url ? <a href={f.url} target="_blank" rel="noreferrer">{f.ticketKey}</a> : f.ticketKey}
            {f.otherKey && <> ↔ {f.otherKey}</>}
          </span>
          <span className="meta">{NAMES[f.rule]} · güven %{Math.round(f.confidence * 100)} · {f.source}</span>
        </header>
        <h3>{f.problem}</h3>
        <ul>{f.evidence.map((e, i) => <li key={i}><b>{e.key}</b> {e.quote}</li>)}</ul>
        {f.approved ? <p className="sent">✓ Yorum {f.ticketKey} kaydına yazıldı.</p> : (
          <div className="actions">
            <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} aria-label="Düzeltme önerisi" />
            <button className="primary" disabled={busy || !text.trim()} onClick={() => act(`/findings/${f.id}/approve`, { suggestion: text })}>Onayla ve yorum yaz</button>
            <button disabled={busy} onClick={() => act(`/findings/${f.id}/reject`, {})}>Yanlış alarm</button>
          </div>
        )}
      </div>
    </article>
  );
}

function App() {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [filter, setFilter] = useState<Rule | ''>('');

  const run = async (path: string, body?: unknown) => {
    setBusy(true); setError('');
    try { setReport(await api(path, body)); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  useEffect(() => { void run('/report'); }, []);

  const shown = report?.findings.filter((f) => !filter || f.rule === filter) ?? [];
  return (
    <main>
      <div className="top">
        <div>
          <h1>Backlog Dedektörü</h1>
          {report && <p className="meta">{report.source} · aktif {report.counts.active}, backlog {report.counts.backlog}, önceki sprint {report.counts.previous} · LLM {report.llm ? `açık (${report.counts.masked} alan maskelendi)` : 'kapalı'}</p>}
        </div>
        <button className="primary" disabled={busy} onClick={() => run('/scan', {})}>{busy ? 'Çalışıyor…' : 'Yeniden tara'}</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {report?.warnings.map((w, i) => <p className="alert" key={i}>{w}</p>)}
      {report && (
        <>
          <div className="rules">
            {report.rules.map((r) => (
              <div key={r.rule} className={`rule ${filter === r.rule ? 'on' : ''} ${r.muted ? 'muted' : ''}`}>
                <button onClick={() => setFilter(filter === r.rule ? '' : r.rule)} aria-pressed={filter === r.rule}>
                  <b>{report.findings.filter((f) => f.rule === r.rule).length}</b> {NAMES[r.rule]}
                </button>
                <button className="link" disabled={busy} onClick={() => run(`/rules/${r.rule}`, { muted: !r.muted })}>
                  {r.muted ? `Aç (${r.reason} susturuldu)` : 'Sustur'}
                </button>
              </div>
            ))}
          </div>
          <p className="meta">Gizlenen: {report.hidden.belowThreshold} eşik altı (%{Math.round(report.threshold * 100)}), {report.hidden.rejected} reddedilen, {report.hidden.muted} susturulan</p>
          {shown.map((f) => <Card key={f.id} f={f} busy={busy} act={run} />)}
          {!shown.length && <p>Gösterilecek bulgu yok.</p>}
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
