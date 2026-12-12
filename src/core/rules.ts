import type { Candidate, Ticket } from './types.ts';
import { fold, fullText, jaccard, linked, sentences, similarityIndex, tokens, type Similarity } from './text.ts';

const open = (t: Ticket) => t.bucket !== 'previous' && !t.done;

/* ---------- 1. Ölçülebilir olmayan kabul kriteri ---------- */

// Türkçe kökler ek alabilir; İngilizce sözcükler tam eşleşir.
const VAGUE_TR = ['hizli', 'kolay', 'kullanici dostu', 'sorunsuz', 'uygun sekilde', 'uygun bir', 'yeterli', 'mumkun oldugunca',
  'performansli', 'esnek', 'modern', 'sik bir', 'duzgun', 'makul', 'gerektiginde', 'iyilestiril', 'daha iyi', 'optimize', 'akici', 'anlasilir'];
const VAGUE_EN = ['fast', 'quickly', 'easy', 'easily', 'user[- ]friendly', 'intuitive', 'seamless(ly)?', 'robust', 'appropriate(ly)?',
  'as needed', 'properly', 'performant', 'flexible', 'reasonable', 'improved', 'better'];
const VAGUE = new RegExp(`\\b(?:(?:${VAGUE_TR.join('|')})[a-z]*|(?:${VAGUE_EN.join('|')})\\b)`, 'g');
const MEASURABLE = /\d+\s*(%|ms\b|sn\b|saniye|dakika|saat|gun|adim|tik|kez|adet|karakter|mb\b|gb\b|seconds?|minutes?|hours?|days?|steps?|clicks?)|%\s*\d+|[<>≤≥]\s*\d+|en (fazla|az|gec) \d+|(at (most|least)|within|under) \d+/;
const NEEDS_AC = /story|hikaye|task|gorev|feature|ozellik|improvement|issue/;

export function vagueCriteria(tickets: Ticket[]): Candidate[] {
  const out: Candidate[] = [];
  for (const t of tickets.filter(open)) {
    if (!t.acceptanceCriteria.length) {
      if (!NEEDS_AC.test(fold(t.type))) continue;
      out.push({ rule: 'olculemez-ac', ticketKey: t.key, confidence: 0.85, source: 'kural',
        problem: 'Kabul kriteri yok.',
        suggestion: 'En az bir “Verilen / Olduğunda / O zaman” kriteri ve ölçülebilir bir eşik ekleyin.',
        evidence: [{ key: t.key, quote: t.title }] });
      continue;
    }
    const hits = t.acceptanceCriteria.flatMap((line) => {
      const f = fold(line);
      const words = MEASURABLE.test(f) ? [] : (f.match(VAGUE) ?? []);
      return words.length ? [{ line, words }] : [];
    });
    if (!hits.length) continue;
    // Eşleşen parçayı özgün yazımıyla göster.
    const terms = [...new Set(hits.flatMap(({ line, words }) => words.map((w) => line.slice(fold(line).indexOf(w), fold(line).indexOf(w) + w.length))))];
    out.push({ rule: 'olculemez-ac', ticketKey: t.key, confidence: Math.min(0.92, 0.72 + 0.08 * hits.length), source: 'kural',
      problem: `Ölçülemeyen ifade: ${terms.map((x) => `“${x}”`).join(', ')}.`,
      suggestion: `${terms.map((x) => `“${x}”`).join(', ')} yerine sayı, birim ve ölçüm koşulu yazın (ör. “p95 yanıt süresi ≤ 2 sn”).`,
      evidence: hits.slice(0, 3).map((h) => ({ key: t.key, quote: h.line })) });
  }
  return out;
}

/* ---------- 2. Eksik bağımlılık ---------- */

const DEP_WORDS = /bagli|bagimli|sonra|tamamlan|beklen|gerektir|oncesinde|depends|after|blocked|requires|once .* (is )?(done|ready)/;

export function missingDependencies(tickets: Ticket[]): Candidate[] {
  const byKey = new Map(tickets.map((t) => [t.key, t]));
  const out: Candidate[] = [];
  for (const t of tickets.filter(open)) {
    const seen = new Set<string>();
    for (const line of sentences(fullText(t))) {
      for (const key of line.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? []) {
        const other = byKey.get(key);
        if (!other || other.key === t.key || other.done || linked(t, other) || seen.has(key)) continue;
        seen.add(key);
        out.push({ rule: 'eksik-bagimlilik', ticketKey: t.key, otherKey: key, source: 'kural',
          confidence: DEP_WORDS.test(fold(line)) ? 0.9 : 0.55,
          problem: `${key} metinde geçiyor ama bağlantı tanımlı değil.`,
          suggestion: `${t.key} → “is blocked by ${key}” bağlantısını ekleyin ya da bağımlılık yoksa atfı netleştirin.`,
          evidence: [{ key: t.key, quote: line }] });
      }
    }
    if (t.bucket !== 'active') continue;
    for (const l of t.links.filter((x) => x.type === 'blocked_by')) {
      const other = byKey.get(l.key);
      if (!other || other.done || other.bucket === 'active') continue;
      out.push({ rule: 'eksik-bagimlilik', ticketKey: t.key, otherKey: other.key, confidence: 0.95, source: 'kural',
        problem: `Engelleyen ${other.key} açık ve aktif sprintte değil.`,
        suggestion: `${other.key} işini sprinte alın ya da ${t.key} işini sprintten çıkarın.`,
        evidence: [{ key: t.key, quote: t.title }, { key: other.key, quote: other.title }] });
    }
  }
  return out;
}

/* ---------- 3. Önceki sprintle örtüşme ---------- */

export function previousOverlap(tickets: Ticket[], sim: Similarity): Candidate[] {
  const previous = tickets.filter((t) => t.bucket === 'previous');
  const out: Candidate[] = [];
  for (const t of tickets.filter(open)) {
    const best = previous.map((p) => ({ p, s: sim(t.key, p.key) })).sort((a, b) => b.s - a.s)[0];
    if (!best || best.s < 0.35) continue;
    const { p, s } = best;
    const confidence = Math.min(0.95, 0.4 + s * 0.7) * (linked(t, p) ? 0.7 : 1);
    out.push({ rule: 'onceki-sprint', ticketKey: t.key, otherKey: p.key, confidence, source: 'kural',
      problem: `Önceki sprintteki ${p.key} ile %${Math.round(s * 100)} metin benzerliği.`,
      suggestion: `${p.key} kapsamıyla farkı tek cümleyle yazın; fark yoksa ${t.key} kaydını kapatın.`,
      evidence: [{ key: t.key, quote: t.title }, { key: p.key, quote: p.title }] });
  }
  return out;
}

/* ---------- 4. Çelişen gereksinim ---------- */

const QUANTITY = /(\d+(?:[.,]\d+)?)\s*(%|ms|sn|saniye|dakika|saat|gun|hafta|ay|yil|mb|gb|karakter|deneme|kez|adet|tl|seconds?|minutes?|hours?|days?|attempts?)(?![a-z])/g;
const REQUIRED = /zorunlu(?! degil)|mecburi|mandatory|\brequired\b|\bmust\b(?! not)/;
const OPTIONAL = /opsiyonel|istege bagli|zorunlu degil|zorunlu olmamali|\boptional\b|must not be required/;

function facts(t: Ticket) {
  return sentences(fullText(t)).map((line) => {
    const f = fold(line);
    const quantities = [...f.matchAll(QUANTITY)].map((m) => ({ value: m[1]!.replace(',', '.'), unit: m[2]! }));
    const context = tokens(f.replace(QUANTITY, ' ').replace(REQUIRED, ' ').replace(OPTIONAL, ' '));
    return { line, context, quantities, required: REQUIRED.test(f), optional: OPTIONAL.test(f) };
  });
}

export function contradictions(tickets: Ticket[], sim: Similarity): Candidate[] {
  const list = tickets.filter((t) => t.bucket !== 'previous');
  const out: Candidate[] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!, b = list[j]!;
      if ((a.done && b.done) || sim(a.key, b.key) < 0.12) continue;
      let best: Candidate | undefined;
      for (const x of facts(a)) for (const y of facts(b)) {
        const overlap = jaccard(x.context, y.context);
        if (overlap < 0.35) continue;
        const units = x.quantities.flatMap((q) => y.quantities.filter((r) => r.unit === q.unit && r.value !== q.value).map((r) => [q, r] as const));
        const modal = (x.required && y.optional) || (x.optional && y.required);
        if (!units.length && !modal) continue;
        const confidence = Math.min(0.92, 0.5 + overlap * 0.6);
        if (best && best.confidence >= confidence) continue;
        const what = units.length ? `${units[0]![0].value} ${units[0]![0].unit} ↔ ${units[0]![1].value} ${units[0]![1].unit}` : 'zorunlu ↔ isteğe bağlı';
        best = { rule: 'celiski', ticketKey: a.key, otherKey: b.key, confidence, source: 'kural',
          problem: `${a.key} ve ${b.key} çelişiyor: ${what}.`,
          suggestion: `Geçerli değeri seçin (${what}) ve ${a.key} ile ${b.key} metinlerini eşitleyin.`,
          evidence: [{ key: a.key, quote: x.line }, { key: b.key, quote: y.line }] };
      }
      if (best) out.push(best);
    }
  }
  return out;
}

export function runRules(tickets: Ticket[]): Candidate[] {
  const sim = similarityIndex(tickets);
  return [...contradictions(tickets, sim), ...vagueCriteria(tickets), ...missingDependencies(tickets), ...previousOverlap(tickets, sim)];
}
