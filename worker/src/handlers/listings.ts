/*
 * Gece hattının ilan ayrıştırma ucu: POST /internal/parseListing.
 * Eskiden ilan listesindeki (jobIndex) ilanlarda yalnızca başlık, şirket, yer ve tarih vardı; eski hat ilan metnini
 * saklamıyordu. Python hattı ilan sayfasını okur (robots.txt'e uyarak) ve metni buraya gönderir; AI yalnızca Worker'dan
 * çağrılır ve aiUsage'e düşer (uid yok: sistem işi). Sonucu Python jobDetails/{ilan} belgesine yazar.
 * Nitelikler iki dilde döner (requirementsTr/En, preferredTr/En): eskiden tek liste Türkçe isteniyordu ama model Almanca
 * ilanlarda maddeleri çoğu zaman çevirmeden bırakıyordu; site dili ne ise o liste gösterilir.
 * Kimlik: üye token'ı değil, JOB_PARSE_KEY ortak anahtarı (GitHub Actions secret'ı ile aynı).
 */
import { z } from 'zod';
import { AiError, runTask } from '../ai/index.js';
import type { Env } from '../env.js';
import { Firestore } from '../google/firestore.js';
import { ApiError } from '../lib/http.js';
import type { UsageRecord } from '../ai/usage.js';

/** Sayfa metninin AI'a giden en fazla uzunluğu: ilan gövdesi buna sığar, menü ve alt bilgi kesilir */
export const MAX_TEXT = 12_000;

// Sınırlar (madde sayısı, uzunluk, tarih biçimi, süre aralığı) şemada değil tidy()'de uygulanır: eskiden şemadaydı ve
// model 9 madde yazınca bütün yanıt reddediliyordu. Structured outputs bu sınırları zaten desteklemiyor.
const item = z.string();

export const ListingSchema = z.object({
  isJobAd: z.boolean().describe('false if the page is not an internship/job ad: login wall, cookie wall, search results, error page, or "this position is no longer available"'),
  closed: z.boolean().describe('true if the page says the position is closed, expired, already filled or no longer available ("Diese Stellenanzeige ist abgelaufen", "Stelle wurde bereits besetzt", "no longer accepting applications"), even when isJobAd is false'),
  language: z.string().nullable().describe('ISO 639-1 language the ad itself is written in'),
  // Önce İngilizce, sonra ondan Türkçe: Almancadan doğrudan Türkçeye çeviride model kelimeleri Almanca bırakıyordu
  requirementsEn: z.array(item).describe('Required qualifications ("you have", "requirements", "Ihr Profil") TRANSLATED INTO ENGLISH, most important first; [] if none'),
  preferredEn: z.array(item).describe('Nice-to-have qualifications ("a plus", "preferred", "wünschenswert") TRANSLATED INTO ENGLISH; [] if none'),
  requirementsTr: z.array(item).describe('requirementsEn translated into Turkish, same order and count; no German/French words left'),
  preferredTr: z.array(item).describe('preferredEn translated into Turkish, same order and count'),
  deadline: z.string().nullable().describe('Application deadline YYYY-MM-DD, null if not stated'),
  start: z.string().nullable().describe('Start date as YYYY-MM-DD if exact, else a short Turkish phrase (e.g. "Mart 2027", "esnek"); null if not stated'),
  durationMonths: z.number().nullable().describe('Minimum (or only) duration in months; weeks / 4.3; null if not stated'),
  durationMaxMonths: z.number().nullable().describe('Maximum duration in months if a range is given, else null'),
});
export type Listing = z.infer<typeof ListingSchema>;

const list = (xs: string[], max: number) => xs.map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, max);
const months = (n: number | null) => (n === null || !Number.isFinite(n) || n < 0 || n > 24 ? null : n);

/** Modelin yanıtını sınırlara oturtur: fazla madde kırpılır, biçimi bozuk tarih/dil/süre null olur. */
export function tidy(l: Listing): Listing {
  return {
    ...l,
    language: l.language && /^[a-z]{2}$/i.test(l.language.trim()) ? l.language.trim().toLowerCase() : null,
    requirementsEn: list(l.requirementsEn, 8), requirementsTr: list(l.requirementsTr, 8),
    preferredEn: list(l.preferredEn, 6), preferredTr: list(l.preferredTr, 6),
    deadline: l.deadline && /^\d{4}-\d{2}-\d{2}$/.test(l.deadline) ? l.deadline : null,
    start: l.start ? l.start.trim().slice(0, 40) || null : null,
    durationMonths: months(l.durationMonths), durationMaxMonths: months(l.durationMaxMonths),
  };
}

export const LISTING_SYSTEM = `You read the visible text of a web page that should be an internship ad and extract facts for a Turkish job board.
Use only what the page states. Skip company boilerplate, benefits and legal notices.
The site is shown in English and Turkish, so every qualification is given twice: first "requirementsEn"/"preferredEn"
fully in English, whatever language the ad is in (German, French, Italian…), then "requirementsTr"/"preferredTr" as the
Turkish translation of those English lists.
Never copy a sentence or word in the ad's own language into the Tr or En lists: translate it, field-of-study names too
(Wirtschaftsingenieurwesen = endüstri mühendisliği / industrial engineering). Write each item under 15 words,
without bullets, and keep tool and product names as written (SAP, Power BI, MS Office).
"start": YYYY-MM-DD if exact, else a short Turkish phrase (e.g. "Mart 2027", "esnek", "anlaşmaya göre").
If a month is given without a day, use the 1st for the deadline.`;

/** Uzun anahtarlar için sabit süreli karşılaştırma (anahtarı tahmin etmeye karşı) */
function sameKey(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

export async function parseListing(req: Request, env: Env, deps: { db?: Firestore; fetch?: typeof fetch; log?: (r: UsageRecord) => Promise<void> } = {}): Promise<Listing> {
  const key = env.JOB_PARSE_KEY ?? '';
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (key.length < 32 || !sameKey(got, key)) throw new ApiError('permission-denied', 'bad_key');
  const body = (await req.json().catch(() => ({}))) as { jobId?: unknown; text?: unknown };
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const jobId = typeof body.jobId === 'string' ? body.jobId.slice(0, 120) : '';
  if (text.length < 200) throw new ApiError('invalid-argument', 'text_too_short');
  try {
    return tidy(await runTask({
      uid: null, task: 'parseListing', system: LISTING_SYSTEM, input: text.slice(0, MAX_TEXT), schema: ListingSchema,
      meta: { feature: 'jobIndex', jobId },
    }, { env, db: deps.log ? undefined : (deps.db ?? new Firestore(env)), log: deps.log, fetch: deps.fetch }));
  } catch (e) {
    throw new ApiError('unavailable', e instanceof AiError ? `ai_${e.reason}` : 'ai_api_error');
  }
}
