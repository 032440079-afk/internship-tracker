/*
 * Başvuru asistanı: bir ilanın kullanıcının Erasmus+ staj koşullarına uyup uymadığı. Kurallar burada ve SABİT
 * (yapay zekâ yalnızca ilandan bilgileri çıkarır; karar bu dosyada verilir), böylece aynı ilan her seferinde aynı
 * sonucu alır ve kurallar testle korunur.
 * Kaynak: BUÜ 2026-1 Erasmus Staj Yönergesi (en az 60 gün; 1 Haziran–31 Ekim 2027; dijital staja +5 puan),
 * Erasmus+ Programme Guide (ev sahibi olamayanlar: AB kurumları, AB programlarını yöneten kuruluşlar, öğrencinin
 * ülkesinin diplomatik temsilcilikleri) ve kullanıcının kendi bilgileri.
 *
 * Eskiden (v1) her uyarı 12, her engel 50 puan düşürüyordu ve tek uyarı kararı "sor"a çeviriyordu: "ücret yazmıyor"
 * ile "tarihler hiç tutmuyor" aynı ağırlıktaydı. Artık (v2) her kontrolün kendi ağırlığı var; dil, öğrenim düzeyi,
 * bölüm, öğrencilik şartı, vize süresi ve ev sahibi türü de bakılıyor; kişisel kriterler kullanıcı başına.
 */

/** Erasmus+ programına katılan ülkeler (ISO 3166-1 alfa-2). "ask": 2027'de katılıyor, okulun hibesinde yok → ofise sor. */
export const ERASMUS_COUNTRIES: Record<string, 'yes' | 'ask'> = {
  AT: 'yes', BE: 'yes', BG: 'yes', HR: 'yes', CY: 'yes', CZ: 'yes', DK: 'yes', EE: 'yes', FI: 'yes', FR: 'yes',
  DE: 'yes', GR: 'yes', HU: 'yes', IE: 'yes', IT: 'yes', LV: 'yes', LT: 'yes', LU: 'yes', MT: 'yes', NL: 'yes',
  PL: 'yes', PT: 'yes', RO: 'yes', SK: 'yes', SI: 'yes', ES: 'yes', SE: 'yes',
  IS: 'yes', LI: 'yes', NO: 'yes', MK: 'yes', RS: 'yes',
  GB: 'ask', CH: 'ask',
};

/** Türk vatandaşının ulusal (D tipi) vize ya da oturum izni gerektiği yerler: TR hariç hepsi; randevu + işlem süresi. */
const VISA_FREE_FOR: Record<string, string[]> = { TR: ['TR'] };

export type Cefr = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
/** Kullanıcının dil seviyesi: CEFR ya da ana dil. Eskiden ana dil C2 yazılırdı; ana dil artık ayrı ve her seviyeyi karşılar. */
export type LangLevel = Cefr | 'native';
const CEFR_RANK: Record<LangLevel, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6, native: 7 };
const levelText = (l: LangLevel) => (l === 'native' ? 'ana dil' : l);
export type DegreeLevel = 'bachelor' | 'master' | 'phd';

export interface Criteria {
  availableFrom: string;   // YYYY-MM-DD
  availableTo: string;
  windowFrom: string;      // Erasmus ilanının hareketlilik penceresi
  windowTo: string;
  minDays: number;
  /** Bildiği diller ve seviyesi, ISO 639-1 → CEFR ya da 'native' (ana dil). */
  languages: Record<string, LangLevel>;
  degreeLevel: DegreeLevel;
  /** Bölüm ve yakın alanlar (küçük harf, İngilizce ve Türkçe); ilanın istediği alanla eşleştirilir. */
  fields: string[];
  citizenship: string;     // ISO alfa-2
  /** Vize için başlangıçtan önce gereken gün (randevu + karar). */
  visaLeadDays: number;
}

export const MY_CRITERIA: Criteria = {
  availableFrom: '2027-07-01',
  availableTo: '2027-09-29',
  windowFrom: '2027-06-01',
  windowTo: '2027-10-31',
  minDays: 60,
  languages: { tr: 'native', en: 'C1' },
  degreeLevel: 'bachelor',
  fields: ['industrial engineering', 'endüstri mühendisliği', 'engineering', 'operations', 'supply chain', 'logistics',
    'business', 'management', 'economics', 'data', 'analytics', 'production', 'manufacturing', 'quality'],
  citizenship: 'TR',
  visaLeadDays: 60,
};

/** Kayıtlı kriterlerle varsayılanları birleştirir (eski kayıtlarda yeni alanlar yok). */
export function withDefaults(saved: Partial<Criteria> | undefined | null): Criteria {
  const c = { ...MY_CRITERIA, ...(saved ?? {}) };
  return { ...c, languages: { ...(saved?.languages ?? MY_CRITERIA.languages) }, fields: (c.fields ?? []).map((f) => f.toLowerCase().trim()).filter(Boolean) };
}

export interface LanguageReq { code: string; level: Cefr | null; required: boolean }

/** Yapay zekânın ilandan çıkardığı bilgiler (bilinmeyen alan null). v2 alanları eski kayıtlarda olmayabilir. */
export interface JobFacts {
  title: string;
  company: string;
  country: string | null;          // ISO alfa-2
  city: string | null;
  isInternship: boolean;
  startDate: string | null;        // YYYY-MM-DD
  endDate: string | null;
  durationMonths: number | null;
  paid: boolean | null;
  salaryText: string | null;
  englishLevel: Cefr | null;       // istenen İngilizce seviyesi
  otherLanguages: string[];        // v1: ör. "German (fluent)"; v2'de languages kullanılır
  languages?: LanguageReq[];       // v2: istenen/artı sayılan diller (İngilizce dahil)
  digital: boolean;                // veri, yazılım, dijital dönüşüm içeriği
  workPermitRequired: boolean;     // "must have right to work / no sponsorship"
  localEnrollmentRequired: boolean;// "must be enrolled at a <ülke> university"
  degreeLevels?: DegreeLevel[];    // v2: hangi öğrenim düzeyleri başvurabilir; [] = belirtilmemiş
  studentStatus?: 'enrolled' | 'graduate' | 'any' | null; // v2: öğrenci mi olmalı, mezun mu
  fields?: string[];               // v2: istenen bölümler/alanlar
  excludedHost?: boolean;          // v2: AB kurumu, AB programı yöneten kuruluş, diplomatik temsilcilik
  applicationDeadline: string | null;
  contactEmail: string | null;
}

/** info: bilgi amaçlı, puanı etkilemez */
export type Check = 'pass' | 'info' | 'warn' | 'fail';
export interface Reason { code: string; check: Check; text: string; weight: number }
export interface Eligibility {
  verdict: 'fit' | 'ask' | 'no'; score: number; erasmusBonus: number; reasons: Reason[];
  version: 2;
}

/** Uyarı ağırlıkları (puandan düşülen). Engeller (fail) kararı doğrudan "uygun değil" yapar. */
export const WEIGHTS = {
  countryAsk: 15, countryUnknown: 10,
  datesNone: 25, datesPartial: 15, datesUnknown: 8, startLate: 10,
  durationLong: 10,
  languageStep: 10, languageFar: 25, languageMissing: 30,
  degreeUnknownMaster: 10,
  fieldMismatch: 15,
  permit: 8, visaTight: 15,
  unpaid: 6, paidUnknown: 3,
} as const;
/** Bu ağırlığın üstündeki tek bir uyarı da ev sahibine sormayı gerektirir */
const ASK_THRESHOLD = 10;
const FIT_SCORE = 80;

const day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86400000;
const LANG_NAMES: Record<string, string> = { en: 'İngilizce', de: 'Almanca', fr: 'Fransızca', nl: 'Felemenkçe', es: 'İspanyolca',
  it: 'İtalyanca', pt: 'Portekizce', pl: 'Lehçe', sv: 'İsveççe', da: 'Danca', fi: 'Fince', no: 'Norveççe', cs: 'Çekçe', tr: 'Türkçe' };
const langName = (c: string) => LANG_NAMES[c] ?? c.toUpperCase();

/** v1 kayıtlarındaki dil bilgisini v2 biçimine çevirir */
function languageReqs(job: JobFacts): LanguageReq[] {
  if (job.languages?.length) return job.languages.map((l) => ({ ...l, code: l.code.toLowerCase() }));
  const out: LanguageReq[] = [];
  if (job.englishLevel) out.push({ code: 'en', level: job.englishLevel, required: true });
  for (const o of job.otherLanguages ?? []) out.push({ code: o, level: null, required: true }); // kod bilinmiyor: metin
  return out;
}

export function evaluate(job: JobFacts, c: Criteria = MY_CRITERIA, today = new Date()): Eligibility {
  const reasons: Reason[] = [];
  const add = (code: string, check: Check, text: string, weight = 0) => reasons.push({ code, check, text, weight: check === 'warn' ? weight : 0 });
  const todayDay = Math.floor(today.getTime() / 86400000);

  if (!job.isInternship) add('type', 'fail', 'Staj ilanı değil');
  if (job.excludedHost) add('host', 'fail', 'Ev sahibi Erasmus+ stajına uygun değil (AB kurumu, AB programı yöneten kuruluş ya da diplomatik temsilcilik)');

  // Ülke
  const cc = job.country?.toUpperCase() ?? null;
  if (!cc) add('country', 'warn', 'Ülke belirsiz', WEIGHTS.countryUnknown);
  else if (cc === c.citizenship) add('country', 'fail', 'Kendi ülken: Erasmus stajı yurt dışında olmalı');
  else if (ERASMUS_COUNTRIES[cc] === 'yes') add('country', 'pass', `${cc} Erasmus+ ülkesi`);
  else if (ERASMUS_COUNTRIES[cc] === 'ask') add('country', 'warn', `${cc}: 2027'de Erasmus+'a katılıyor, okulun hibesinde yok — ofise sor`, WEIGHTS.countryAsk);
  else add('country', 'fail', `${cc} Erasmus+ ülkesi değil`);

  // Tarih: müsaitlik penceresiyle çakışan gün sayısı en az minDays olmalı
  const availFrom = day(c.availableFrom), availTo = day(c.availableTo);
  let startDay: number | null = null;
  if (job.startDate && job.endDate) {
    startDay = day(job.startDate);
    const overlap = Math.min(day(job.endDate), availTo) - Math.max(startDay, availFrom) + 1;
    if (overlap >= c.minDays) add('dates', 'pass', `Tarihlerinle ${overlap} gün çakışıyor`);
    else if (overlap > 0) add('dates', 'warn', `Tarihlerinle yalnızca ${overlap} gün çakışıyor (en az ${c.minDays}) — tarih esnetmeyi sor`, WEIGHTS.datesPartial);
    else add('dates', 'warn', 'İlan tarihleri müsaitliğinle çakışmıyor — kendi tarihlerin için sor', WEIGHTS.datesNone);
  } else if (job.startDate) {
    startDay = day(job.startDate);
    if (startDay >= day(c.windowFrom) && startDay <= availFrom + 31) add('dates', 'pass', `Başlangıç ${job.startDate}`);
    else add('dates', 'warn', `Başlangıç ${job.startDate} — ${c.availableFrom} başlangıcı için sor`, WEIGHTS.startLate);
  } else {
    add('dates', 'warn', `Tarih yazmıyor — ${c.availableFrom} – ${c.availableTo} için sor`, WEIGHTS.datesUnknown);
  }

  // Süre: kesin başlangıç ve bitiş varsa onlar esas (yukarıda bakıldı); ayrıca yazan "N ay" çelişebilir
  if (job.durationMonths !== null && !(job.startDate && job.endDate)) {
    const days = Math.round(job.durationMonths * 30);
    const mine = availTo - availFrom + 1;
    if (days < c.minDays) add('duration', 'fail', `${job.durationMonths} ay: Erasmus için en az ${c.minDays} gün gerekir`);
    else if (days > mine + 5) add('duration', 'warn', `${job.durationMonths} ay: senin müsaitliğin ~${Math.round(mine / 30)} ay — kısaltmayı sor`, WEIGHTS.durationLong);
    else add('duration', 'pass', `${job.durationMonths} ay`);
  }

  // Diller: her istenen dil kullanıcının seviyesiyle karşılaştırılır; "artı" sayılan diller puanı etkilemez
  const reqs = languageReqs(job);
  if (!reqs.length) add('language', 'pass', 'Dil şartı yazmıyor');
  for (const r of reqs) {
    const mine = c.languages[r.code];
    const label = r.code.length === 2 ? langName(r.code) : r.code; // v1 kayıtlarında kod yerine metin olabilir
    if (!r.required) { add(`lang-${r.code}`, 'info', `${label} artı sayılıyor${mine ? ` (sende ${levelText(mine)})` : ''}`); continue; }
    if (!mine) add(`lang-${r.code}`, 'warn', `${label}${r.level ? ` ${r.level}` : ''} isteniyor — sende yok`, WEIGHTS.languageMissing);
    else if (!r.level || CEFR_RANK[mine] >= CEFR_RANK[r.level]) add(`lang-${r.code}`, 'pass', `${label}${r.level ? ` ${r.level}` : ''} isteniyor, sende ${levelText(mine)}`);
    else {
      const gap = CEFR_RANK[r.level] - CEFR_RANK[mine];
      add(`lang-${r.code}`, 'warn', `${label} ${r.level} isteniyor, sende ${levelText(mine)}`, gap >= 2 ? WEIGHTS.languageFar : WEIGHTS.languageStep);
    }
  }

  // Öğrencilik ve öğrenim düzeyi
  if (job.studentStatus === 'graduate') add('status', 'fail', 'Yalnızca mezunlar başvurabiliyor');
  else if (job.studentStatus === 'enrolled') add('status', 'pass', 'Öğrenci olmak şart — uyuyorsun');
  if (job.localEnrollmentRequired) add('enrollment', 'fail', 'Yerel bir üniversitede kayıtlı olmak şart');
  const levels = job.degreeLevels ?? [];
  if (levels.length) {
    if (levels.includes(c.degreeLevel)) add('degree', 'pass', `${degreeName(c.degreeLevel)} öğrencileri başvurabiliyor`);
    else add('degree', 'fail', `Yalnızca ${levels.map(degreeName).join(' / ')} öğrencileri`);
  }

  // Bölüm: ilan alan istiyorsa kullanıcının alanlarından biriyle örtüşmeli
  const wanted = (job.fields ?? []).map((f) => f.toLowerCase());
  if (wanted.length) {
    const hit = wanted.find((w) => c.fields.some((f) => w.includes(f) || f.includes(w)));
    if (hit) add('field', 'pass', `Bölüm uyuyor (${hit})`);
    else add('field', 'warn', `İstenen bölüm: ${job.fields!.join(', ')} — senin alanınla örtüşmüyor`, WEIGHTS.fieldMismatch);
  }

  // Vize ve çalışma izni
  if (job.workPermitRequired) add('permit', 'warn', 'Çalışma izni şartı yazıyor — Erasmus statüsüyle geleceğini belirt', WEIGHTS.permit);
  if (cc && !(VISA_FREE_FOR[c.citizenship] ?? []).includes(cc) && cc !== c.citizenship) {
    const start = startDay ?? availFrom;
    const left = start - todayDay;
    if (left < c.visaLeadDays) add('visa', 'warn', `Vize gerekiyor ve başlangıca ${left} gün var (en az ${c.visaLeadDays}) — erteleme sor`, WEIGHTS.visaTight);
    else add('visa', 'info', `Vize gerekiyor: başlangıçtan en az ${c.visaLeadDays} gün önce başvur`);
  }

  // Ücret
  if (job.paid === true) add('paid', 'pass', job.salaryText ? `Ücretli: ${job.salaryText}` : 'Ücretli');
  else if (job.paid === false) add('paid', 'warn', 'Ücretsiz (hibe yalnızca 60 gün)', WEIGHTS.unpaid);
  else add('paid', 'warn', 'Ücret yazmıyor', WEIGHTS.paidUnknown);

  // Son başvuru
  if (job.applicationDeadline) {
    const left = day(job.applicationDeadline) - todayDay;
    if (left < 0) add('deadline', 'fail', `Son başvuru geçmiş (${job.applicationDeadline})`);
    else if (left <= 7) add('deadline', 'info', `Son başvuruya ${left} gün kaldı — acele et`);
  }

  const erasmusBonus = job.digital ? 5 : 0;
  if (job.digital) add('digital', 'pass', 'Dijital içerik: Erasmus sıralamasında +5 puan (koordinatör kabul mektubuna yazmalı)');

  const fails = reasons.some((r) => r.check === 'fail');
  const penalty = reasons.reduce((s, r) => s + r.weight, 0);
  const score = fails ? Math.min(30, Math.max(0, 100 - penalty)) : Math.max(0, Math.min(100, 100 - penalty + erasmusBonus));
  const mustAsk = reasons.some((r) => r.check === 'warn' && r.weight >= ASK_THRESHOLD);
  return { verdict: fails ? 'no' : !mustAsk && score >= FIT_SCORE ? 'fit' : 'ask', score, erasmusBonus, reasons, version: 2 };
}

function degreeName(d: DegreeLevel): string {
  return d === 'bachelor' ? 'Lisans' : d === 'master' ? 'Yüksek lisans' : 'Doktora';
}

/** CV uyumu: şart başına kanıt. Puanı model değil bu fonksiyon verir (aynı girdi → aynı puan, nedeni görünür). */
export interface Requirement { text: string; kind: 'must' | 'nice'; status: 'met' | 'partial' | 'missing'; evidence: string | null }
export function requirementScore(reqs: Requirement[]): number | null {
  if (!reqs.length) return null;
  const w = (r: Requirement) => (r.kind === 'must' ? 2 : 1);
  const got = (r: Requirement) => (r.status === 'met' ? 1 : r.status === 'partial' ? 0.5 : 0);
  const max = reqs.reduce((s, r) => s + w(r), 0);
  return Math.round((100 * reqs.reduce((s, r) => s + w(r) * got(r), 0)) / max);
}

/**
 * Genel uyum: uygun değilse en fazla 30; değilse Erasmus uygunluğu %40, CV uyumu %60.
 * CV uyumu daha ağır: uygunluk çoğu ilanda yüksek çıkar, ayırt edici olan CV.
 */
export function overallFit(e: Pick<Eligibility, 'verdict' | 'score'>, ats: number): number {
  const v = Math.round(0.4 * e.score + 0.6 * ats);
  return e.verdict === 'no' ? Math.min(30, v) : v;
}
