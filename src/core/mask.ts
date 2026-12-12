/** LLM'e giden metinde hassas alanları yer tutucuyla değiştirir; yanıtta geri açar. */
const PATTERNS: [string, RegExp][] = [
  ['SECRET', /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|lin_api_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})/g],
  ['SECRET', /(?<=\b(?:password|passwd|parola|sifre|şifre|token|api[_-]?key)\s*[:=]\s*)[^\s,;]+/gi],
  ['URL', /\bhttps?:\/\/[^\s)\]]+/g],
  ['EMAIL', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['IBAN', /\bTR\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/g],
  ['KART', /\b(?:\d[ -]?){15}\d\b/g],
  ['TEL', /(?<!\d)(?:\+90|0)[ -]?\(?5\d{2}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}(?!\d)/g],
  ['TCKN', /(?<!\d)[1-9]\d{10}(?!\d)/g],
  ['IP', /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
];

export function createMasker(terms: string[] = []) {
  const forward = new Map<string, string>();
  const back = new Map<string, string>();
  const counts = new Map<string, number>();
  const put = (kind: string, value: string) => {
    let ph = forward.get(value);
    if (!ph) {
      const n = (counts.get(kind) ?? 0) + 1;
      counts.set(kind, n);
      ph = `[${kind}_${n}]`;
      forward.set(value, ph);
      back.set(ph, value);
    }
    return ph;
  };
  const custom = terms.map((t) => t.trim()).filter(Boolean).sort((a, b) => b.length - a.length)
    .map((t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'));
  return {
    mask(text: string) {
      let s = text;
      for (const re of custom) s = s.replace(re, (m) => put('GIZLI', m));
      for (const [kind, re] of PATTERNS) s = s.replace(re, (m) => put(kind, m));
      return s;
    },
    unmask: (text: string) => text.replace(/\[[A-Z]+_\d+\]/g, (m) => back.get(m) ?? m),
    get count() { return back.size; },
  };
}
