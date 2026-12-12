import type { Ticket } from './types.ts';

const FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** Türkçe ve İngilizce metni aynı biçimde karşılaştırmak için küçük harfe ve ASCII'ye indirger. */
export const fold = (s: string) =>
  s.replace(/İ/g, 'i').toLowerCase().replace(/[çğıöşüâîû]/g, (c) => FOLD[c] ?? c);

const STOP = new Set(
  ('ve veya ile icin bir bu su o da de ki mi olan olarak olmali gibi daha en cok her sonra once ise ' +
   'kullanici kullanicilar sistem the a an and or of to in on for with is are be as by it this that user users should must can').split(' '),
);

/** Türkçe ekleri kabaca atmak için her kelimenin ilk 5 harfi alınır. */
export const tokens = (s: string): string[] =>
  (fold(s).match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.slice(0, 5));

export const fullText = (t: Ticket) => [t.title, t.description, ...t.acceptanceCriteria].join('\n');

export const sentences = (s: string) => s.split(/(?<=[.!?;])\s+|\n+/).map((x) => x.trim()).filter(Boolean);

export function jaccard(a: string[], b: string[]): number {
  const x = new Set(a), y = new Set(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const v of x) if (y.has(v)) inter++;
  return inter / (x.size + y.size - inter);
}

/** TF-IDF kosinüs benzerliği; başlık iki kat ağırlıklıdır. */
export function similarityIndex(tickets: Ticket[]) {
  const docs = new Map(tickets.map((t) => [t.key, tokens(`${t.title}\n${fullText(t)}`)]));
  const df = new Map<string, number>();
  for (const d of docs.values()) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const vectors = new Map<string, Map<string, number>>();
  for (const [key, d] of docs) {
    const v = new Map<string, number>();
    for (const w of d) v.set(w, (v.get(w) ?? 0) + Math.log(1 + docs.size / df.get(w)!));
    const norm = Math.hypot(...v.values()) || 1;
    for (const [w, x] of v) v.set(w, x / norm);
    vectors.set(key, v);
  }
  return (a: string, b: string) => {
    const x = vectors.get(a), y = vectors.get(b);
    if (!x || !y) return 0;
    let dot = 0;
    for (const [w, n] of x) dot += n * (y.get(w) ?? 0);
    return dot;
  };
}
export type Similarity = ReturnType<typeof similarityIndex>;

export const linked = (a: Ticket, b: Ticket) =>
  a.links.some((l) => l.key === b.key) || b.links.some((l) => l.key === a.key);
