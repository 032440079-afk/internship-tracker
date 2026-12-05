/*
 * Humanizer: yapay zekânın yazdığı başvuru e-postası ve ön yazıyı gerçek bir öğrencinin yazdığı gibi okunur yapmak.
 * İki adım: (1) bu dosyadaki kalıplarla "yapay zekâ izi" sayılır (kod, deterministik, testli); (2) iz varsa
 * Sonnet metni olguları değiştirmeden yeniden yazar (handlers/assistant.ts). Dış "humanizer" servisi kullanılmaz:
 * CV ve ön yazı yalnızca Anthropic'e gider (CLAUDE.md kuralı).
 * Kalıplar İngilizce: taslaklar İngilizce yazılıyor. Kaynak: Wikipedia "Signs of AI writing" ve işe alımcıların
 * en sık şikâyet ettiği ifadeler.
 */

export interface Tell { key: string; label: string; count: number; examples: string[] }

interface Pattern { key: string; label: string; re: RegExp }

const w = (words: string) => new RegExp(`\\b(?:${words})\\b`, 'gi');

export const PATTERNS: Pattern[] = [
  { key: 'emDash', label: 'Uzun tire (—)', re: /\s?—\s?/g },
  { key: 'opener', label: 'Kalıp açılış', re: /\b(?:I am writing to (?:express|apply)|I hope (?:this|my) (?:email|message) finds you well|I am reaching out to)\b/gi },
  { key: 'closer', label: 'Kalıp kapanış', re: /\b(?:Thank you for (?:your )?(?:time and (?:your )?)?consideration|I look forward to the opportunity|Please do not hesitate to|I would welcome the opportunity)\b/gi },
  { key: 'enthusiasm', label: 'Abartılı heves', re: w("passionate|thrilled|excited to|eager to|deeply (?:interested|motivated)|truly|genuinely") },
  { key: 'buzzword', label: 'Moda sözcük', re: w("delve|leverage|leveraging|utili[sz]e|synergy|dynamic|fast-paced|cutting-edge|innovative|robust|seamless(?:ly)?|tapestry|testament|embark|realm|landscape|foster|spearhead(?:ed)?|pivotal|invaluable|hone[sd]?|unwavering|meticulous|showcase|ever-evolving|navigate|journey") },
  { key: 'fit', label: 'Boş uygunluk iddiası', re: /\b(?:perfect (?:fit|match)|unique opportunity|align(?:s)? perfectly|I am confident that|I believe I (?:would be|am) (?:a|an) (?:great|ideal|strong))\b/gi },
  { key: 'transition', label: 'Yapay geçiş sözcüğü', re: /(?:^|[.!?]\s+)(?:Moreover|Furthermore|Additionally|In conclusion|Overall|Ultimately),/gim },
  { key: 'notOnly', label: '"Not only… but also" kalıbı', re: /\bnot only\b[^.]{0,80}\bbut also\b/gi },
  { key: 'inToday', label: '"In today\'s…" girişi', re: /\bin today's\b/gi },
  { key: 'exclaim', label: 'Ünlem', re: /!(?=\s|$)/g },
];

/** Metindeki yapay zekâ izlerini sayar. Boş dizi = temiz. */
export function findTells(text: string): Tell[] {
  const out: Tell[] = [];
  for (const p of PATTERNS) {
    const raw = [...text.matchAll(p.re)].map((m) => m[0].trim());
    const count = p.key === 'emDash' ? (text.match(/—/g) ?? []).length : raw.length;
    // Geçiş kalıbı önceki cümlenin noktalamasını da yakalar; örnekte yalnızca sözcük kalsın (ünlemde ünlemin kendisi)
    const matches = raw.map((m) => (p.key === 'exclaim' ? m : m.replace(/^[.!?]\s*/, ''))).filter(Boolean);
    if (count) out.push({ key: p.key, label: p.label, count, examples: [...new Set(matches.map((m) => m.toLowerCase()))].slice(0, 4) });
  }
  return out;
}

export const tellCount = (tells: Tell[]) => tells.reduce((s, t) => s + t.count, 0);

/** Taslak yazılırken modele baştan söylenen üslup kuralları (izleri kaynağında azaltır). */
export const STYLE_RULES = `Style (it must read like a real student wrote it, not an AI):
- No em dashes (—); use commas or full stops.
- Do not use: "I am writing to express", "I hope this email finds you well", "passionate", "thrilled", "excited to",
  "eager to", "delve", "leverage", "utilize", "dynamic", "fast-paced", "cutting-edge", "innovative", "robust",
  "seamless", "testament", "journey", "navigate", "perfect fit", "unique opportunity", "I am confident that",
  "Moreover", "Furthermore", "Additionally", "In conclusion", "not only ... but also", exclamation marks.
- Plain, specific sentences of varied length. Say concrete things (a course, a project, a number from the CV)
  instead of adjectives about yourself. Contractions are fine.`;

export const HUMANIZE_SYSTEM = `You edit internship application texts so they read like a real university student wrote them.
Rewrite ONLY the wording. Keep every fact, name, date, number, course, company, role and link exactly as given;
never add a new fact, skill or claim, and never remove the Erasmus+ dates or practical details.
Keep the signature block exactly as it is, character for character. Keep roughly the same length (not longer).
Keep the same language (English). If coverLetter is "", return "".

${STYLE_RULES}

The input lists the AI-sounding phrases found by a checker; remove or replace all of them.`;

/** Yeniden yazılan metin güvenli mi: imza aynen duruyor, tarihler kaybolmamış, uzunluk makul */
export function safeRewrite(before: string, after: string, mustKeep: string[]): boolean {
  if (!after.trim()) return false;
  if (after.length > before.length * 1.35 + 80) return false;
  return mustKeep.filter(Boolean).every((k) => !before.includes(k) || after.includes(k));
}
