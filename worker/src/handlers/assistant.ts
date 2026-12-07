/*
 * Başvuru asistanı. Eskiden yalnızca admin (kurucu) kullanıyordu (2026-11-25); artık bütün üyelere açık
 * (kullanıcı kararı 2026-12-06): analiz 1 ATS, taslak 1 ön yazı kredisi düşer, AI hata verirse iade edilir. Akış:
 *   1. assistantAnalyze: ilan linki ya da metni → Haiku bilgileri çıkarır → criteria.ts kararı verir → Haiku ATS skoru
 *   2. assistantDraft:   Sonnet e-posta + ön yazı yazar (gerçek bilgilerle), lab için kabul mektubu taslağı eklenir
 *   3. assistantApprove: kullanıcının düzenlediği metin KENDİ Gmail'inde (Google izniyle) CV ekli TASLAK olur;
 *      "Gönder"e kullanıcı basar
 * Hiçbir şey kullanıcı onayı olmadan dışarı gitmez. Kayıtlar users/{uid}/applications altında; istemci yalnızca okur.
 */
import { z } from 'zod';
import { AiError, runTask } from '../ai/index.js';
import { evaluate, overallFit, requirementScore, withDefaults, type Criteria, type LangLevel, type DegreeLevel, type Eligibility, type JobFacts } from '../apply/criteria.js';
import { createGmailDraft, disconnectUser, driveFile, googleToken, startUserOAuth, userAccessToken, userGoogle, userOAuthConfigured, type Attachment } from '../apply/google.js';
import { refundCredit, spendCredit, type CreditKind, type Spent } from '../ai/quota.js';
import { schoolById } from '../schools/index.js';
import { findTells, HUMANIZE_SYSTEM, safeRewrite, tellCount, type Tell } from '../apply/humanize.js';
import { fetchJobText, MAX_CHARS } from '../apply/page.js';
import { acceptanceLetter, ATS_SYSTEM, AtsSchema, CV_SYSTEM, CvSchema, DraftSchema, draftSystem, JobFactsSchema, PARSE_SYSTEM, STUDENT_CERT_SYSTEM, StudentCertSchema, TRANSCRIPT_SYSTEM, TranscriptSchema } from '../apply/prompts.js';
import { arrayUnion, serverTime } from '../google/firestore.js';
import { CONSENT_VERSION } from '../config.js';
import type { Ctx } from '../lib/context.js';
import { rateLimit, requireMember } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const appPath = (uid: string, id: string) => `users/${uid}/applications/${id}`;

// Hazır kabul mektubu e-postanın sonuna bu ayraçla eklenir; humanizer mektuba dokunmaz (alanları sabit olmalı)
const LETTER_MARK = '\n\n---\nTo make it quick, here is a ready-to-sign acceptance letter text';
type Draft = { subject: string; body: string; coverLetter: string };
/** reason: neden yeniden yazılmadı (ai_error: AI'a ulaşılamadı, unsafe: imza/tarih bozuldu ya da uzadı, no_gain: iz azalmadı) */
export interface HumanizerResult { found: number; remaining: number; rewritten: boolean; tells: Tell[]; reason?: 'ai_error' | 'unsafe' | 'no_gain' }

/**
 * Taslağı yapay zekâ izlerinden arındırır. İz yoksa AI çağrılmaz. Yeniden yazım imzayı ya da tarihleri bozarsa,
 * ya da daha az iz bırakmıyorsa eski metin kalır: humanizer hiçbir zaman taslağı kötüleştirmez.
 */
async function humanizeDraft(ctx: Ctx, uid: string, d: Draft, mustKeep: string[]): Promise<{ draft: Draft; humanizer: HumanizerResult }> {
  const all = (x: Draft) => `${x.subject}\n${x.body}\n${x.coverLetter}`;
  const before = findTells(all(d));
  const found = tellCount(before);
  if (!found) return { draft: d, humanizer: { found: 0, remaining: 0, rewritten: false, tells: [] } };
  let out: Draft;
  try {
    out = await runTask({
      uid, task: 'humanize', system: HUMANIZE_SYSTEM,
      input: `AI-SOUNDING PHRASES FOUND:\n${before.map((t) => `- ${t.label} (${t.count}): ${t.examples.join(', ')}`).join('\n')}\n\nDRAFT (JSON):\n${JSON.stringify(d)}`,
      schema: DraftSchema, meta: { feature: 'assistant', step: 'humanize' },
    }, { env: ctx.env, db: ctx.db });
  } catch {
    // Humanizer çalışmazsa taslak yine teslim edilir; kalan izler ekranda görünür
    return { draft: d, humanizer: { found, remaining: found, rewritten: false, tells: before, reason: 'ai_error' } };
  }
  const ok = safeRewrite(d.body, out.body, mustKeep) && safeRewrite(d.coverLetter || ' ', out.coverLetter || ' ', mustKeep);
  const after = findTells(all(out));
  if (!ok || tellCount(after) >= found) return { draft: d, humanizer: { found, remaining: found, rewritten: false, tells: before, reason: ok ? 'no_gain' : 'unsafe' } };
  return { draft: { ...out, coverLetter: d.coverLetter ? out.coverLetter : '' }, humanizer: { found, remaining: tellCount(after), rewritten: true, tells: after } };
}

/*
 * Belgelerin (transkript, öğrenci belgesi) AI'a gitmesi ve Gmail bağlantısı 2026-12-06 rıza metniyle geldi. Eski
 * metni kabul etmiş üyeler AI'a veri gönderen ya da Google'a bağlanan işlemlerden önce güncel metni onaylar
 * (gizlilik politikasının "Değişiklikler" bölümündeki söz).
 */
type UserDoc = { consents?: { version?: string }[] };
const hasConsent = (u: UserDoc) => (u.consents ?? []).some((c) => c?.version === CONSENT_VERSION);
function requireConsent(u: UserDoc) {
  if (!hasConsent(u)) throw new ApiError('failed-precondition', 'consent_update_required');
}

export async function consentAccept(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, user } = await requireMember(ctx);
  if (data.version !== CONSENT_VERSION) throw new ApiError('invalid-argument', 'consent_required');
  if (!hasConsent(user)) await ctx.db.batch().update(`users/${uid}`, { consents: arrayUnion({ version: CONSENT_VERSION, at: new Date() }) }).commit();
  return { ok: true };
}

/** Admin (kurucu) kredi harcamaz; diğer üyeler için işlem başında düşülür */
async function spend(ctx: Ctx, uid: string, kind: CreditKind): Promise<Spent | null> {
  return ctx.claims?.admin === true ? null : spendCredit(ctx.db, uid, kind);
}
async function refund(ctx: Ctx, uid: string, s: Spent | null) {
  if (s) await refundCredit(ctx.db, uid, s);
}

function aiFail(e: unknown): never {
  if (e instanceof ApiError) throw e;
  throw new ApiError('unavailable', e instanceof AiError ? `ai_${e.reason}` : 'ai_api_error');
}

type DocKind = 'cv' | 'transcript' | 'studentCert' | 'internshipCert';
export const DOC_KINDS: DocKind[] = ['cv', 'transcript', 'studentCert', 'internshipCert'];
/*
 * Noter onaylı (imzalı) zorunlu staj belgesi (2026-12-07): yalnızca saklanır ve kişi isterse Gmail taslağına eklenir.
 * AI'a gitmez (CLAUDE.md'deki liste: CV, transkript, öğrenci belgesi, ön yazı); okunmadığı için özeti yoktur ve
 * academicContext'e girmez. Bu küme değişirse gizlilik metni ve CONSENT_VERSION birlikte değişir.
 */
export const AI_DOC_KINDS = ['cv', 'transcript', 'studentCert'] as const;
type AiDocKind = (typeof AI_DOC_KINDS)[number];
const isAiDoc = (k: DocKind): k is AiDocKind => (AI_DOC_KINDS as readonly string[]).includes(k);
interface DocMeta { filename?: string; size?: number; uploadedAt?: string; summary?: unknown; attach?: boolean }

async function profileOf(ctx: Ctx, uid: string) {
  const a = ((await ctx.db.get(`users/${uid}`)).get('assistant') ?? {}) as {
    cvText?: string; facts?: string; signature?: string; name?: string; department?: string; deadline?: string; criteria?: Partial<Criteria>;
    docs?: Partial<Record<DocKind, DocMeta>>;
  };
  // Yalnızca gerçekten yüklenmiş belgeler; CV varsayılan olarak taslağa eklenir, diğerleri kişi isterse
  const docs: Partial<Record<DocKind, Required<DocMeta>>> = {};
  for (const k of DOC_KINDS) {
    const d = a.docs?.[k];
    if (d?.filename) docs[k] = { filename: d.filename, size: d.size ?? 0, uploadedAt: d.uploadedAt ?? '', summary: d.summary ?? null, attach: d.attach ?? k === 'cv' };
  }
  return {
    cvText: a.cvText ?? '', facts: a.facts ?? '', signature: a.signature ?? '', name: a.name ?? '', department: a.department ?? '',
    deadline: a.deadline ?? '', criteria: withDefaults(a.criteria), docs,
  };
}

/*
 * Yüklenen PDF'ler (CV, transkript, öğrenci belgesi). Firebase Storage yok (Spark): PDF kullanıcının kendi alt
 * belgelerinde base64 tutulur. Kurallar gereği yalnızca sahibi okur, istemci yazamaz; hesap silinince
 * recursiveDelete ile gider. Eskiden tek belgeye sığsın diye sınır ~700 KB'ydi ve taranmış (e-Devlet) belgeler
 * yüklenemiyordu; artık base64 metin 900 KB'lık parçalara bölünür ({kind}, {kind}_p1, …), sınır 4 MB.
 */
const DOC_PATH = (uid: string, kind: DocKind) => `users/${uid}/private/${kind}`;
const PART_PATH = (uid: string, kind: DocKind, i: number) => (i === 0 ? DOC_PATH(uid, kind) : `${DOC_PATH(uid, kind)}_p${i}`);
export const CV_MAX_BYTES = 4 * 1024 * 1024;
const PART_CHARS = 900_000;
const MAX_PARTS = Math.ceil((CV_MAX_BYTES * 4) / 3 / PART_CHARS);

/** base64 metni Firestore belge sınırına sığan parçalara böler */
export function splitParts(b64: string, size = PART_CHARS): string[] {
  const out: string[] = [];
  for (let i = 0; i < b64.length; i += size) out.push(b64.slice(i, i + size));
  return out.length ? out : [''];
}

/** Saklanan PDF'i parçalarından birleştirir; yoksa null */
async function readPdf(ctx: Ctx, uid: string, kind: DocKind): Promise<{ filename: string; pdf: string } | null> {
  const head = await ctx.db.get(DOC_PATH(uid, kind));
  if (!head.exists) return null;
  const parts = [String(head.get('pdf') ?? '')];
  const n = Number(head.get('parts') ?? 1);
  for (let i = 1; i < n; i++) parts.push(String((await ctx.db.get(PART_PATH(uid, kind, i))).get('pdf') ?? ''));
  return { filename: String(head.get('filename') || ''), pdf: parts.join('') };
}

/** base64 PDF'i doğrular: geçerli base64, boyut sınırı, "%PDF" imzası. Ham bayt boyutunu döndürür. */
export function checkPdf(b64: string): number {
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new ApiError('invalid-argument', 'cv_not_pdf');
  const size = Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  if (size > CV_MAX_BYTES) throw new ApiError('invalid-argument', 'cv_too_large');
  if (!atob(b64.slice(0, 8)).startsWith('%PDF')) throw new ApiError('invalid-argument', 'cv_not_pdf');
  return size;
}

const FALLBACK_NAMES: Record<DocKind, string> = {
  cv: 'CV.pdf', transcript: 'Transcript.pdf', studentCert: 'Student-certificate.pdf', internshipCert: 'Internship-form.pdf',
};
const READERS: Record<AiDocKind, { system: string; schema: z.ZodTypeAny; input: string }> = {
  cv: { system: CV_SYSTEM, schema: CvSchema, input: 'Read the attached CV.' },
  transcript: { system: TRANSCRIPT_SYSTEM, schema: TranscriptSchema, input: 'Read the attached transcript.' },
  studentCert: { system: STUDENT_CERT_SYSTEM, schema: StudentCertSchema, input: 'Read the attached student certificate.' },
};

/**
 * PDF yükleme. CV, transkript ve öğrenci belgesini Haiku okur, özeti profile yazılır; staj belgesi okunmadan
 * saklanır. PDF her durumda taslak eki için saklanır.
 */
export async function assistantDocUpload(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, user } = await requireMember(ctx);
  requireConsent(user);
  const kind = DOC_KINDS.find((k) => k === data.kind);
  if (!kind) throw new ApiError('invalid-argument', 'bad_doc_kind');
  await rateLimit(ctx, uid, 'assistant');
  const b64 = typeof data.data === 'string' ? data.data.replace(/^data:application\/pdf;base64,/, '').replace(/\s/g, '') : '';
  const size = checkPdf(b64);
  const filename = (str(data.filename, 120) || FALLBACK_NAMES[kind]).replace(/[^\p{L}\p{N} ._()-]/gu, '_');
  let parsed: Record<string, unknown> = {};
  if (isAiDoc(kind)) {
    const r = READERS[kind];
    try {
      parsed = await runTask({
        uid, task: 'parseCv', system: r.system, input: r.input,
        documents: [{ mediaType: 'application/pdf', data: b64 }], schema: r.schema as z.ZodType<Record<string, unknown>>,
        meta: { feature: 'assistant', step: kind },
      }, { env: ctx.env, db: ctx.db });
    } catch (e) { aiFail(e); }
  }
  // CV'nin tam metni ayrı alanda (analizler onu kullanır); özet yalnızca alanlar. AI'a gitmeyen belgenin özeti yok.
  const { text, ...rest } = parsed as { text?: string };
  const summary = isAiDoc(kind) ? rest : null;
  const prev = (await profileOf(ctx, uid)).docs[kind];
  const meta = { filename, size, uploadedAt: new Date().toISOString(), summary, attach: prev?.attach ?? kind === 'cv' };
  const patch: Record<string, unknown> = { [`assistant.docs.${kind}`]: meta };
  if (kind === 'cv' && typeof text === 'string') patch['assistant.cvText'] = text.slice(0, 20_000);
  const parts = splitParts(b64);
  const batch = ctx.db.batch()
    .set(DOC_PATH(uid, kind), { owner: uid, filename, size, parts: parts.length, pdf: parts[0], uploadedAt: serverTime() });
  for (let i = 1; i < MAX_PARTS; i++) {
    // Önceki (daha büyük) yüklemeden kalan parçalar silinir
    if (i < parts.length) batch.set(PART_PATH(uid, kind, i), { owner: uid, pdf: parts[i] });
    else batch.delete(PART_PATH(uid, kind, i));
  }
  await batch.update(`users/${uid}`, patch).commit();
  return { kind, doc: meta, ...(kind === 'cv' ? { cvText: String(text ?? '').slice(0, 20_000) } : {}) };
}

const docKindOf = (v: unknown) => {
  const kind = DOC_KINDS.find((k) => k === v);
  if (!kind) throw new ApiError('invalid-argument', 'bad_doc_kind');
  return kind;
};

/**
 * Saklanan PDF'i sahibine döndürür (görüntülemek için). Eskiden yüklenen belge yalnızca özetiyle görünüyordu.
 * Okuma kotası için: özet profilde, PDF yalnızca kişi "Aç"a basınca (en çok 5 belge) okunur.
 */
export async function assistantDocGet(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = await requireMember(ctx);
  const kind = docKindOf(data.kind);
  await rateLimit(ctx, uid, 'assistant');
  const stored = await readPdf(ctx, uid, kind);
  if (!stored?.pdf) throw new ApiError('not-found', 'doc_missing');
  return { kind, filename: stored.filename || FALLBACK_NAMES[kind], data: stored.pdf };
}

/** Belgeyi siler: PDF'in bütün parçaları ve profildeki özeti. CV metni (cvText) elle düzenlenebildiği için kalır. */
export async function assistantDocDelete(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = await requireMember(ctx);
  const kind = docKindOf(data.kind);
  await rateLimit(ctx, uid, 'assistant');
  const batch = ctx.db.batch();
  for (let i = 0; i < MAX_PARTS; i++) batch.delete(PART_PATH(uid, kind, i));
  // updateMask'te olup değeri olmayan alan Firestore'da silinir
  await batch.update(`users/${uid}`, { [`assistant.docs.${kind}`]: undefined }).commit();
  return { ok: true, kind };
}

/** Taslağa eklenecek belgeler: işaretli yüklemeler; CV yüklenmediyse Drive'daki dosya */
async function attachmentsFor(ctx: Ctx, uid: string, docs: Awaited<ReturnType<typeof profileOf>>['docs'], withCv: boolean): Promise<Attachment[]> {
  const out: Attachment[] = [];
  for (const k of DOC_KINDS) {
    if (k === 'cv' ? !withCv : !docs[k]?.attach) continue;
    const stored = docs[k] ? await readPdf(ctx, uid, k) : null;
    if (stored?.pdf) out.push({ filename: stored.filename || FALLBACK_NAMES[k], mimeType: 'application/pdf', data: Uint8Array.from(atob(stored.pdf), (c) => c.charCodeAt(0)) });
    else if (k === 'cv' && ctx.claims?.admin === true && ctx.env.CV_DRIVE_FILE_ID) out.push(await driveFile(ctx.env, ctx.env.CV_DRIVE_FILE_ID));
  }
  return out;
}

/** Transkript ve öğrenci belgesinden modele giden kısa, resmi bilgi (CV'nin arkasına eklenir) */
export function academicContext(docs: Partial<Record<DocKind, { summary: unknown }>>): string {
  const parts: string[] = [];
  const tr = docs.transcript?.summary as z.infer<typeof TranscriptSchema> | undefined;
  if (tr) {
    const head = [tr.department, tr.school, tr.classYear ? `year ${tr.classYear}` : null,
      tr.gpa ? `GPA ${tr.gpa}${tr.gpaScale ? `/${tr.gpaScale}` : ''}` : null, tr.creditsCompleted ? `${tr.creditsCompleted} credits completed` : null].filter(Boolean).join(', ');
    const courses = tr.courses.filter((c) => c.grade).slice(0, 60).map((c) => `${c.nameEn}${c.grade ? ` (${c.grade})` : ''}`).join('; ');
    parts.push(`OFFICIAL TRANSCRIPT: ${head}.${tr.highlights.length ? `\nStrongest courses: ${tr.highlights.join(', ')}.` : ''}${courses ? `\nCourses: ${courses}.` : ''}`);
  }
  const sc = docs.studentCert?.summary as z.infer<typeof StudentCertSchema> | undefined;
  if (sc) {
    parts.push(`STUDENT CERTIFICATE: ${[sc.enrolled === false ? 'not an active student' : 'active student', sc.department, sc.school,
      sc.classYear ? `year ${sc.classYear}` : null, sc.issueDate ? `issued ${sc.issueDate}` : null].filter(Boolean).join(', ')}.`);
  }
  return parts.join('\n\n');
}
const candidate = (p: Awaited<ReturnType<typeof profileOf>>) => {
  const extra = academicContext(p.docs);
  return `CANDIDATE CV:\n${p.cvText}${extra ? `\n\n${extra}` : ''}`;
};

const atsScore = (a: unknown) => (typeof (a as { score?: unknown })?.score === 'number' ? (a as { score: number }).score : 0);
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'native'];
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);

/** İstemciden gelen kriterleri doğrular; geçersiz alan sessizce varsayılana döner */
function cleanCriteria(v: unknown): Partial<Criteria> {
  if (!v || typeof v !== 'object') return {};
  const o = v as Record<string, unknown>;
  const out: Partial<Criteria> = {};
  const from = isoDate(o.availableFrom), to = isoDate(o.availableTo);
  if (from && to && from <= to) { out.availableFrom = from; out.availableTo = to; }
  if (o.languages && typeof o.languages === 'object') {
    const langs: Record<string, LangLevel> = {};
    for (const [k, lv] of Object.entries(o.languages as Record<string, unknown>).slice(0, 12)) {
      if (/^[a-z]{2}$/.test(k) && typeof lv === 'string' && LEVELS.includes(lv)) langs[k] = lv as LangLevel;
    }
    if (Object.keys(langs).length) out.languages = langs;
  }
  if (o.degreeLevel === 'bachelor' || o.degreeLevel === 'master' || o.degreeLevel === 'phd') out.degreeLevel = o.degreeLevel as DegreeLevel;
  if (Array.isArray(o.fields)) out.fields = o.fields.filter((f): f is string => typeof f === 'string').map((f) => f.trim().toLowerCase().slice(0, 60)).filter(Boolean).slice(0, 30);
  if (typeof o.citizenship === 'string' && /^[A-Za-z]{2}$/.test(o.citizenship)) out.citizenship = o.citizenship.toUpperCase();
  return out;
}

export async function assistantProfileGet(ctx: Ctx) {
  const { uid, user } = await requireMember(ctx);
  const p = await profileOf(ctx, uid);
  const isAdmin = ctx.claims?.admin === true;
  const google = await userGoogle(ctx.db, uid);
  return {
    ...p, cvDriveConfigured: (isAdmin && !!ctx.env.CV_DRIVE_FILE_ID) || !!p.docs.cv,
    credits: { ats: Number(user.credits?.ats ?? 0), coverLetters: Number(user.credits?.coverLetters ?? 0) },
    unlimited: isAdmin, consentNeeded: !hasConsent(user), consentVersion: CONSENT_VERSION,
    // Kurucunun env bağlantısı admin için yedek: kendi hesabını bağlamamış olsa da taslak açılabilir
    google: { ...google, available: userOAuthConfigured(ctx.env), fallback: isAdmin && !!ctx.env.GOOGLE_OAUTH_REFRESH_TOKEN },
  };
}

/** Google izin ekranının adresi (istemci oraya yönlenir; dönüş GET /google/callback) */
export async function googleAuthUrl(ctx: Ctx) {
  const { uid, email, user } = await requireMember(ctx);
  requireConsent(user);
  await rateLimit(ctx, uid, 'profile');
  return { url: await startUserOAuth(ctx.env, ctx.db, uid, email) };
}

export async function googleDisconnect(ctx: Ctx) {
  const { uid } = await requireMember(ctx);
  await disconnectUser(ctx.db, uid);
  return { ok: true };
}

export async function assistantProfileSave(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = await requireMember(ctx);
  await rateLimit(ctx, uid, 'assistant');
  const current = await profileOf(ctx, uid);
  await ctx.db.batch().update(`users/${uid}`, {
    'assistant.cvText': str(data.cvText, 20_000), 'assistant.facts': str(data.facts, 4_000),
    'assistant.signature': str(data.signature, 500), 'assistant.name': str(data.name, 100),
    'assistant.department': str(data.department, 150),
    'assistant.deadline': isoDate(data.deadline) ?? '',
    'assistant.criteria': cleanCriteria(data.criteria),
    // "Taslağa ekle" işaretleri yalnızca yüklenmiş belgeler için
    ...Object.fromEntries(DOC_KINDS.filter((k) => current.docs[k] && typeof (data.attach as Record<string, unknown> | undefined)?.[k] === 'boolean')
      .map((k) => [`assistant.docs.${k}.attach`, (data.attach as Record<string, boolean>)[k]])),
  }).commit();
  // Kriterler değişince eski analizler yeniden puanlanır: karar kural tabanlı, AI gerekmez, kredi harcanmaz
  const criteria = (await profileOf(ctx, uid)).criteria;
  const rows = await ctx.db.where(`users/${uid}/applications`, 'owner', uid, 300);
  if (rows.length) {
    const b = ctx.db.batch();
    for (const r of rows) {
      const d = r.data()!;
      if (!d.job) continue;
      const eligibility = evaluate(d.job as JobFacts, criteria);
      b.update(appPath(uid, r.id), { eligibility, overall: overallFit(eligibility, atsScore(d.ats)) });
    }
    await b.commit();
  }
  return { ok: true, rescored: rows.length };
}

export async function assistantAnalyze(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, user } = await requireMember(ctx);
  requireConsent(user);
  await rateLimit(ctx, uid, 'assistant');
  const url = str(data.url, 2000);
  const pasted = str(data.text, MAX_CHARS);
  const hostType = data.hostType === 'lab' ? 'lab' : 'company';
  if (!url && pasted.length < 200) throw new ApiError('invalid-argument', 'need_url_or_text');
  const profile = await profileOf(ctx, uid);
  if (!profile.cvText) throw new ApiError('failed-precondition', 'cv_missing');

  const spent = await spend(ctx, uid, 'ats');
  const deps = { env: ctx.env, db: ctx.db };
  let text: string;
  let job: JobFacts;
  let ats: z.infer<typeof AtsSchema>;
  try {
    // Sayfa okunamazsa da kredi iade edilir
    text = pasted.length >= 200 ? pasted : await fetchJobText(url);
    job = await runTask({ uid, task: 'parseJob', system: PARSE_SYSTEM, input: text, schema: JobFactsSchema, meta: { feature: 'assistant' } }, deps);
    ats = await runTask({ uid, task: 'atsAnalysis', system: ATS_SYSTEM, context: candidate(profile), input: `INTERNSHIP AD:\n${text}`, schema: AtsSchema, meta: { feature: 'assistant' } }, deps);
  } catch (e) { await refund(ctx, uid, spent); aiFail(e); }

  const eligibility = evaluate(job, profile.criteria);
  // CV uyumu şart şart: puanı model değil kanıtlar belirler; şart çıkmadıysa modelin kendi puanı kalır
  const modelScore = ats.score;
  ats = { ...ats, score: requirementScore(ats.requirements ?? []) ?? modelScore };
  const overall = overallFit(eligibility, ats.score);
  const id = crypto.randomUUID();
  const contact = str(data.contactEmail, 200) || job.contactEmail || '';
  await ctx.db.batch().create(appPath(uid, id), {
    owner: uid, hostType, url, text, job, eligibility, ats: { ...ats, modelScore }, overall, contact,
    status: 'analyzed', createdAt: serverTime(), updatedAt: serverTime(),
  }).commit();
  return { id, job, eligibility, ats, overall, contact };
}

export async function assistantDraft(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, user } = await requireMember(ctx);
  requireConsent(user);
  await rateLimit(ctx, uid, 'assistant');
  const id = str(data.id, 64);
  const snap = await ctx.db.get(appPath(uid, id));
  if (!snap.exists) throw new ApiError('not-found', 'application_not_found');
  const app = snap.data()!;
  const profile = await profileOf(ctx, uid);
  const hostType = app.hostType === 'lab' ? 'lab' : 'company';
  const job = app.job as JobFacts;
  const signature = profile.signature || profile.name;
  if (!signature) throw new ApiError('failed-precondition', 'name_missing');
  const extra = str(data.notes, 1000);
  const spent = await spend(ctx, uid, 'coverLetters');

  let draft: z.infer<typeof DraftSchema>;
  try {
    draft = await runTask({
      uid, task: 'outreachEmail',
      system: draftSystem({ hostType, criteria: profile.criteria, facts: profile.facts, signature, deadline: profile.deadline }),
      context: candidate(profile),
      input: `INTERNSHIP AD / HOST:\n${String(app.text).slice(0, 15_000)}${extra ? `\n\nEXTRA INSTRUCTIONS FROM THE STUDENT:\n${extra}` : ''}`,
      schema: DraftSchema, meta: { feature: 'assistant', hostType },
    }, { env: ctx.env, db: ctx.db });
  } catch (e) { await refund(ctx, uid, spent); aiFail(e); }

  const mustKeep = [signature, ...dateStrings(profile.criteria)];
  const h = await humanizeDraft(ctx, uid, draft, mustKeep);
  draft = h.draft;

  // Lab ve küçük ev sahipleri için: imzalanacak hazır kabul mektubu e-postanın sonuna eklenir (hız için)
  // Eskiden kurucunun adı, okulu ve bölümü sabitti; artık kişinin profilinden ve okul tablosundan gelir
  const school = schoolById(String(user.schoolId ?? ''));
  const letter = acceptanceLetter({
    studentName: profile.name || signature.split('\n')[0], university: school?.nameEn || school?.name || 'the home university',
    department: profile.department || String(user.student?.department ?? '') || 'undergraduate',
    host: job.company, role: job.title, criteria: profile.criteria,
  });
  const body = data.withLetter === false ? draft.body
    : `${draft.body}${LETTER_MARK} (only your letterhead, signature and stamp are needed):\n\n${letter}`;

  await ctx.db.batch().update(appPath(uid, id), {
    draft: { to: app.contact ?? '', subject: draft.subject, body, coverLetter: draft.coverLetter },
    humanizer: h.humanizer, status: 'drafted', updatedAt: serverTime(),
  }).commit();
  return { id, to: app.contact ?? '', subject: draft.subject, body, coverLetter: draft.coverLetter, humanizer: h.humanizer };
}

/** Taslakta geçen tarihlerin İngilizce yazımları: humanizer bunları silerse yeniden yazım reddedilir */
function dateStrings(c: Criteria): string[] {
  const f = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return [f(c.availableFrom), f(c.availableTo)];
}

/** Kullanıcının düzenlediği taslağı yeniden doğallaştırır ("Daha doğal yaz" düğmesi). Kabul mektubu korunur. */
export async function assistantHumanize(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, user } = await requireMember(ctx);
  requireConsent(user);
  await rateLimit(ctx, uid, 'assistant');
  const id = str(data.id, 64);
  const snap = await ctx.db.get(appPath(uid, id));
  if (!snap.exists) throw new ApiError('not-found', 'application_not_found');
  const profile = await profileOf(ctx, uid);
  const full = str(data.body, 20_000);
  const cut = full.indexOf(LETTER_MARK);
  const body = cut >= 0 ? full.slice(0, cut) : full;
  const tail = cut >= 0 ? full.slice(cut) : '';
  const d: Draft = { subject: str(data.subject, 200), body, coverLetter: str(data.coverLetter, 10_000) };
  if (!d.subject || !d.body) throw new ApiError('invalid-argument', 'empty_draft');
  const signature = profile.signature || profile.name;
  const h = await humanizeDraft(ctx, uid, d, [...(signature ? [signature] : []), ...dateStrings(profile.criteria)]);
  const out = { subject: h.draft.subject, body: h.draft.body + tail, coverLetter: h.draft.coverLetter };
  await ctx.db.batch().update(appPath(uid, id), {
    draft: { to: str(data.to, 200), ...out }, humanizer: h.humanizer, updatedAt: serverTime(),
  }).commit();
  return { ...out, humanizer: h.humanizer };
}

export async function assistantApprove(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = await requireMember(ctx);
  await rateLimit(ctx, uid, 'assistant');
  const id = str(data.id, 64);
  const to = str(data.to, 200);
  const subject = str(data.subject, 200);
  const body = str(data.body, 20_000);
  const coverLetter = str(data.coverLetter, 10_000);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new ApiError('invalid-argument', 'bad_email');
  if (!subject || !body) throw new ApiError('invalid-argument', 'empty_draft');
  const snap = await ctx.db.get(appPath(uid, id));
  if (!snap.exists) throw new ApiError('not-found', 'application_not_found');

  // Ön yazı ayrı dosya değil, e-postanın sonunda: PDF üretmek için ek araç gerekmesin (Türkçe karakter sorunu da yok)
  const fullBody = coverLetter ? `${body}\n\n---\nCover letter\n\n${coverLetter}` : body;
  // Kişinin kendi Gmail'i; bağlamamışsa yalnızca admin kurucunun env bağlantısına düşer
  let token = await userAccessToken(ctx.env, ctx.db, uid);
  if (!token && ctx.claims?.admin === true && ctx.env.GOOGLE_OAUTH_REFRESH_TOKEN) token = await googleToken(ctx.env);
  if (!token) throw new ApiError('failed-precondition', 'google_not_connected');
  const attachments = await attachmentsFor(ctx, uid, (await profileOf(ctx, uid)).docs, data.attachCv !== false);
  const gmail = await createGmailDraft(token, { to, subject, body: fullBody, attachments });
  await ctx.db.batch().update(appPath(uid, id), {
    draft: { to, subject, body, coverLetter }, gmail, status: 'approved', approvedAt: serverTime(), updatedAt: serverTime(),
  }).commit();
  return { id, ...gmail, cvAttached: attachments.length > 0 };
}

export async function assistantSetStatus(ctx: Ctx, data: Record<string, unknown>) {
  const { uid } = await requireMember(ctx);
  const id = str(data.id, 64);
  const status = str(data.status, 20);
  if (!['analyzed', 'drafted', 'approved', 'sent', 'replied', 'accepted', 'rejected', 'skipped'].includes(status)) throw new ApiError('invalid-argument', 'bad_status');
  const snap = await ctx.db.get(appPath(uid, id));
  if (!snap.exists) throw new ApiError('not-found', 'application_not_found');
  await ctx.db.batch().update(appPath(uid, id), { status, updatedAt: serverTime() }).commit();
  return { ok: true };
}

export async function assistantList(ctx: Ctx) {
  const { uid } = await requireMember(ctx);
  const rows = await ctx.db.where(`users/${uid}/applications`, 'owner', uid, 300);
  return rows.map((s) => {
    const d = s.data()!;
    return { id: s.id, hostType: d.hostType, url: d.url, job: d.job, eligibility: d.eligibility, ats: d.ats, contact: d.contact,
      overall: typeof d.overall === 'number' ? d.overall : overallFit(d.eligibility as Eligibility, atsScore(d.ats)),
      draft: d.draft ?? null, gmail: d.gmail ?? null, humanizer: d.humanizer ?? null, status: d.status, createdAt: d.createdAt ?? null };
  }).sort((a, b) => time(b.createdAt) - time(a.createdAt));
}

function time(v: unknown): number {
  const t = v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? 0 : t;
}
