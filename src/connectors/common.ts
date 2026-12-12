import type { Ticket } from '../core/types.ts';
import { fold } from '../core/text.ts';

const HEADING = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(kabul kriterleri|kabul kriteri|acceptance criteria|ac)\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*(.*)$/;

/** Açıklama içindeki “Kabul Kriterleri” bölümünü ayırır. */
export function splitDescription(raw: string) {
  const rest: string[] = [], ac: string[] = [];
  let inside = false;
  for (const line of raw.split('\n')) {
    const m = fold(line).match(HEADING);
    // "ac" başlığı yalnızca tek başına ya da iki noktayla sayılır.
    if (m && (m[1] !== 'ac' || /:|^\s*#/.test(line) || !m[2])) {
      inside = true;
      const tail = line.slice(line.indexOf(':') + 1).trim();
      if (m[2] && line.includes(':') && tail) ac.push(tail);
      continue;
    }
    if (inside && /^\s*(#{1,6}\s|\*\*[^*]+\*\*\s*:?\s*$)/.test(line)) inside = false;
    const clean = line.replace(/^\s*(?:[-*•]\s+(?:\[[ xX]\]\s*)?|\d+[.)]\s+)/, '').trim();
    if (inside) { if (clean) ac.push(clean); } else rest.push(line);
  }
  return { description: rest.join('\n').trim(), acceptanceCriteria: ac };
}

/** Aynı ticket birden çok kovada gelirse ilk görülen (aktif > backlog > önceki) kalır. */
export function dedupe(tickets: Ticket[]) {
  const seen = new Map<string, Ticket>();
  for (const t of tickets) if (!seen.has(t.key)) seen.set(t.key, t);
  return [...seen.values()];
}

export async function request<T>(url: string, init: RequestInit, label: string, attempt = 0): Promise<T> {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(30_000) });
  // Yazma isteği yalnızca 429'da tekrarlanır; aksi halde yorum iki kez düşebilir.
  if (res.status === 429 && attempt < 3) {
    const wait = Number(res.headers.get('retry-after')) || 2 ** attempt;
    await new Promise((r) => setTimeout(r, Math.min(wait, 30) * 1000));
    return request<T>(url, init, label, attempt + 1);
  }
  if (!res.ok) throw new Error(`${label} isteği başarısız: HTTP ${res.status}`);
  return (await res.json()) as T;
}
