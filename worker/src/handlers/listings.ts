/*
 * Gece hattının ilan ayrıştırma ucu: POST /internal/parseListing.
 * Eskiden ilan listesindeki (jobIndex) ilanlarda yalnızca başlık, şirket, yer ve tarih vardı; eski hat ilan metnini
 * saklamıyordu. Python hattı ilan sayfasını okur (robots.txt'e uyarak) ve metni buraya gönderir; AI yalnızca Worker'dan
 * çağrılır ve aiUsage'e düşer (uid yok: sistem işi). Sonucu Python jobDetails/{ilan} belgesine yazar.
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

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const item = z.string().max(200);

export const ListingSchema = z.object({
  isJobAd: z.boolean().describe('false if the page is not an internship/job ad: login wall, cookie wall, search results, error page, or "this position is no longer available"'),
  closed: z.boolean().describe('true if the page says the position is closed or no longer accepting applications'),
  language: z.string().length(2).nullable().describe('ISO 639-1 language the ad itself is written in'),
  requirements: z.array(item).max(8).describe('Required qualifications ("you have", "requirements", "Ihr Profil"), short, in Turkish, most important first; [] if none'),
  preferred: z.array(item).max(6).describe('Nice-to-have qualifications ("a plus", "preferred", "wünschenswert"), short, in Turkish; [] if none'),
  deadline: date.describe('Application deadline YYYY-MM-DD, null if not stated'),
  start: z.string().max(40).nullable().describe('Start date as YYYY-MM-DD if exact, else a short Turkish phrase (e.g. "Mart 2027", "esnek"); null if not stated'),
  durationMonths: z.number().min(0).max(24).nullable().describe('Minimum (or only) duration in months; weeks / 4.3; null if not stated'),
  durationMaxMonths: z.number().min(0).max(24).nullable().describe('Maximum duration in months if a range is given, else null'),
});
export type Listing = z.infer<typeof ListingSchema>;

export const LISTING_SYSTEM = `You read the visible text of a web page that should be an internship ad and extract facts for a Turkish job board.
Use only what the page states. Skip company boilerplate, benefits and legal notices.
TRANSLATE every item of "requirements" and "preferred" into Turkish, whatever language the ad is in; write each under
15 words, without bullets, and keep tool and product names as written (SAP, Power BI, MS Office).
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
    return await runTask({
      uid: null, task: 'parseListing', system: LISTING_SYSTEM, input: text.slice(0, MAX_TEXT), schema: ListingSchema,
      meta: { feature: 'jobIndex', jobId },
    }, { env, db: deps.log ? undefined : (deps.db ?? new Firestore(env)), log: deps.log, fetch: deps.fetch });
  } catch (e) {
    throw new ApiError('unavailable', e instanceof AiError ? `ai_${e.reason}` : 'ai_api_error');
  }
}
