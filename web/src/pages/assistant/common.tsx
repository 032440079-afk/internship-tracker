import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../../api';

/*
 * Başvuru asistanının iki sayfasının (Belgelerim, Başvurularım) ortak parçaları. Eskiden tek bir admin sayfasıydı
 * (/asistan); 2026-12-06'dan beri bütün üyelere açık. Kararlar sunucuda (worker/src/apply/criteria.ts); sayfalar
 * yalnızca gösterir ve kullanıcının onayını alır. Hiçbir e-posta onaysız gitmez: onay kişinin Gmail'inde taslak açar.
 */

type Check = 'pass' | 'info' | 'warn' | 'fail';
interface Reason { code: string; check: Check; text: string; weight?: number }
interface Requirement { text: string; kind: 'must' | 'nice'; status: 'met' | 'partial' | 'missing'; evidence: string | null }
// Kullanıcının dil seviyesi: CEFR ya da ana dil ('native'). Eskiden ana dil C2 yazılırdı.
export type Cefr = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' | 'native';
export interface Criteria {
  availableFrom: string; availableTo: string; languages: Record<string, Cefr>;
  degreeLevel: 'bachelor' | 'master' | 'phd'; fields: string[]; citizenship: string;
}
export interface Application {
  id: string;
  hostType: 'company' | 'lab';
  url: string;
  job: { title: string; company: string; country: string | null; city: string | null; salaryText: string | null };
  eligibility: { verdict: 'fit' | 'ask' | 'no'; score: number; erasmusBonus: number; reasons: Reason[] };
  ats: { score: number; modelScore?: number; requirements?: Requirement[]; strengths: string[]; gaps: string[]; missingKeywords: string[]; summary: string };
  overall?: number;
  contact: string;
  draft: { to: string; subject: string; body: string; coverLetter: string } | null;
  humanizer?: Humanizer | null;
  gmail: { draftId: string; link: string } | null;
  status: string;
}
// PDF'ten okunan CV özeti (sunucuda Haiku çıkarır)
export interface CvProfile {
  name: string | null;
  education: { school: string; degree: string | null; field: string | null; start: string | null; end: string | null; gpa: string | null }[];
  experience: { title: string; organisation: string; start: string | null; end: string | null; summary: string }[];
  skills: string[]; tools: string[]; languages: { code: string; level: Cefr | null }[]; projects: string[];
  department?: string | null; degreeLevel?: Criteria['degreeLevel'] | null; fields?: string[]; citizenship?: string | null;
  contact?: { email: string | null; phone: string | null; linkedin: string | null };
}
export interface TranscriptSummary {
  school: string | null; department: string | null; degreeLevel: Criteria['degreeLevel'] | null; gpa: string | null; gpaScale: number | null;
  creditsCompleted: number | null; classYear: number | null; highlights: string[];
  courses: { code: string | null; name: string; nameEn: string; grade: string | null; credits: number | null }[];
}
export interface StudentCertSummary {
  name: string | null; school: string | null; department: string | null; degreeLevel: Criteria['degreeLevel'] | null;
  studentNo: string | null; classYear: number | null; enrolled: boolean | null; issueDate: string | null; term: string | null;
}
export type DocKind = 'cv' | 'transcript' | 'studentCert' | 'internshipCert';
export const DOC_KINDS: DocKind[] = ['cv', 'transcript', 'studentCert', 'internshipCert'];
// Noter onaylı zorunlu staj belgesi yapay zekâya gitmez (sunucuda AI_DOC_KINDS): okunmaz, özeti yoktur
export const AI_DOC_KINDS: DocKind[] = ['cv', 'transcript', 'studentCert'];
export interface Doc<S> { filename: string; size: number; uploadedAt: string; summary: S; attach: boolean }
export interface Docs { cv?: Doc<CvProfile>; transcript?: Doc<TranscriptSummary>; studentCert?: Doc<StudentCertSummary>; internshipCert?: Doc<null> }
export interface Profile {
  cvText: string; facts: string; signature: string; name: string; department: string; deadline: string;
  cvDriveConfigured: boolean; criteria: Criteria; docs: Docs;
  /** Kalan krediler; admin (unlimited) harcamaz */
  credits: { ats: number; coverLetters: number }; unlimited: boolean;
  /** Eski rıza metniyle katılan üye: AI ve Google işlemlerinden önce güncel metni onaylar */
  consentNeeded: boolean; consentVersion: string;
  /** Kişinin kendi Gmail bağlantısı; available: sunucuda OAuth istemcisi kurulu mu; fallback: admin için kurucu bağlantısı */
  google: { connected: boolean; email: string | null; available: boolean; fallback: boolean };
}
export const DOC_MAX = 4 * 1024 * 1024; // sunucudaki CV_MAX_BYTES ile aynı
export const fileToBase64 = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] ?? '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(f);
});

// Dil listesi düz metin olarak düzenlenir: "tr:ana dil, en:C1, de:A2". Ana dil sitenin dilindeki sözcükle yazılır
// (nativeWord); okurken iki dildeki karşılıkların hepsi kabul edilir.
export const langsToText = (l: Record<string, Cefr>, nativeWord = 'native') =>
  Object.entries(l).map(([k, v]) => `${k}:${v === 'native' ? nativeWord : v}`).join(', ');
const NATIVE = /^(native|ana ?dil|anadil|mother tongue)$/i;
export function textToLangs(s: string): Record<string, Cefr> {
  const out: Record<string, Cefr> = {};
  for (const part of s.split(/[,;\n]/)) {
    const m = part.trim().match(/^([a-zA-Z]{2})\s*[:=]?\s*(.+)$/);
    if (!m) continue;
    const lv = m[2].trim();
    if (NATIVE.test(lv)) out[m[1].toLowerCase()] = 'native';
    else if (/^(A1|A2|B1|B2|C1|C2)$/i.test(lv)) out[m[1].toLowerCase()] = lv.toUpperCase() as Cefr;
  }
  return out;
}
const fitClass = (n: number) => (n >= 70 ? 'b-hi' : n >= 40 ? 'b-mid' : 'b-lo');

const STATUSES = ['analyzed', 'drafted', 'approved', 'sent', 'replied', 'accepted', 'rejected', 'skipped'];
const ICON: Record<Check, string> = { pass: '✓', info: 'i', warn: '!', fail: '✗' };
const REQ_ICON = { met: '✓', partial: '~', missing: '✗' } as const;
// Humanizer: taslaktaki yapay zekâ izleri (sunucu sayar, Sonnet düzeltir)
export interface Humanizer { found: number; remaining: number; rewritten: boolean; tells: { key: string; label: string; count: number; examples: string[] }[]; reason?: 'ai_error' | 'unsafe' | 'no_gain' }
export type DraftResult = { to: string; subject: string; body: string; coverLetter: string; humanizer?: Humanizer };


/** Profil (belgeler, ölçütler, kredi, Google durumu) ve ortak meşgul/hata durumu */
export function useAssistant() {
  const { t } = useTranslation();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try { setProfile(await call<Profile>('assistantProfileGet')); } catch (e) { setError(t(errorKey(e))); }
  }, [t]);
  useEffect(() => { void reload(); }, [reload]);
  async function run<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(key); setError('');
    try { return await fn(); } catch (e) { setError(t(errorKey(e))); return undefined; } finally { setBusy(''); }
  }
  return { profile, setProfile, reload, busy, setBusy, error, setError, run };
}

/** Rıza metni güncellendiyse kısa açıklama, metnin kendisi ve onay düğmesi; onaylanınca profil yenilenir */
export function ConsentUpdate({ p, onDone }: { p: Profile; onDone: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!p.consentNeeded) return null;
  async function accept() {
    setBusy(true); setErr('');
    try { await call('consentAccept', { version: p.consentVersion }); onDone(); } catch (e) { setErr(t(errorKey(e))); } finally { setBusy(false); }
  }
  return (
    <section className="card stack">
      <h2>{t('assistant.consentUpdate.title')}</h2>
      <p className="muted small">{t('assistant.consentUpdate.text')}</p>
      <p className="small">{t('join.consent')}</p>
      <p className="small"><Link to="/gizlilik">{t('join.readPrivacy')}</Link></p>
      {err && <p className="note error">{err}</p>}
      <button type="button" className="btn" disabled={busy} onClick={accept}>{t('assistant.consentUpdate.accept')}</button>
    </section>
  );
}

/** Kalan ATS analizi ve ön yazı hakkı */
export function Credits({ p }: { p: Profile }) {
  const { t } = useTranslation();
  return <p className="muted small">{p.unlimited ? t('assistant.creditsUnlimited') : t('assistant.credits', p.credits)}</p>;
}

export function AppCard({ a, busy, canSend, onDraft, onHumanize, onApprove, onStatus, onEdit }: {
  a: Application; busy: string;
  /** Gmail bağlı mı (değilse onay düğmesi kapalı) */
  canSend: boolean;
  onDraft: (a: Application, notes: string) => void;
  onHumanize: (a: Application) => void;
  onApprove: (a: Application, attachCv: boolean) => void;
  onStatus: (a: Application, s: string) => void;
  onEdit: (d: NonNullable<Application['draft']>) => void;
}) {
  const { t } = useTranslation();
  const [notes, setNotes] = useState('');
  const [attachCv, setAttachCv] = useState(true);
  const d = a.draft;
  return (
    <article className="card">
      <div className="row between">
        <h3>{a.job.company} — {a.job.title}</h3>
        <div className="job-badges">
          <span className={`badge ${a.eligibility.verdict === 'fit' ? 'b-hi' : a.eligibility.verdict === 'ask' ? 'b-mid' : 'b-lo'}`} title={t('jobs.eligibilityHint')}>
            {t(`assistant.verdict.${a.eligibility.verdict}`)} · {a.eligibility.score}
          </span>
          {typeof a.overall === 'number' && <span className={`badge ${fitClass(a.overall)}`} title={t('assistant.overallHint')}>%{a.overall} {t('jobs.fit')}</span>}
        </div>
      </div>
      <p className="muted small">
        {[a.job.city, a.job.country].filter(Boolean).join(', ')} · {t(`assistant.${a.hostType}`)} · {t('assistant.ats')}: {a.ats.score}/100
        {a.url && <> · <a href={a.url} target="_blank" rel="noreferrer">{t('assistant.open')}</a></>}
      </p>
      <ul className="small">
        {a.eligibility.reasons.map((r) => (
          <li key={r.code} className={`reason ${r.check}`}>
            <strong>{ICON[r.check]}</strong> {r.text}{r.weight ? <span className="muted"> (−{r.weight})</span> : null}
          </li>
        ))}
      </ul>
      {a.ats.requirements && a.ats.requirements.length > 0 && (
        <details>
          <summary className="small">{t('assistant.requirements', { met: a.ats.requirements.filter((r) => r.status === 'met').length, total: a.ats.requirements.length })}</summary>
          {(['must', 'nice'] as const).map((kind) => {
            const items = a.ats.requirements!.filter((r) => r.kind === kind);
            return items.length > 0 && (
              <div key={kind}>
                <h4 className="small muted">{t(kind === 'must' ? 'jobs.qual.required' : 'jobs.qual.preferred')}</h4>
                <ul className="small reqs">
                  {items.map((r, i) => (
                    <li key={i} className={`req ${r.status}`}>
                      <strong>{REQ_ICON[r.status]}</strong> {r.text}
                      {r.evidence && <div className="muted">“{r.evidence}”</div>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </details>
      )}
      <p className="small">{a.ats.summary}</p>
      {a.ats.gaps.length > 0 && <p className="small muted">{t('assistant.gaps')}: {a.ats.gaps.join(' · ')}</p>}
      {a.ats.missingKeywords.length > 0 && <p className="small muted">{t('assistant.keywords')}: {a.ats.missingKeywords.join(', ')}</p>}

      {!d && (
        <div className="stack">
          <input value={notes} placeholder={t('assistant.notesHint')} onChange={(e) => setNotes(e.target.value)} />
          <button type="button" className="btn" disabled={busy === `draft-${a.id}`} onClick={() => onDraft(a, notes)}>
            {busy === `draft-${a.id}` ? t('assistant.working') : t('assistant.draft')}
          </button>
        </div>
      )}

      {d && !a.gmail && (
        <div className="stack">
          <label>{t('assistant.to')}<input type="email" value={d.to} onChange={(e) => onEdit({ ...d, to: e.target.value })} /></label>
          <label>{t('assistant.subject')}<input value={d.subject} onChange={(e) => onEdit({ ...d, subject: e.target.value })} /></label>
          <label>{t('assistant.body')}<textarea rows={14} value={d.body} onChange={(e) => onEdit({ ...d, body: e.target.value })} /></label>
          {a.hostType === 'company' && <label>{t('assistant.coverLetter')}<textarea rows={14} value={d.coverLetter} onChange={(e) => onEdit({ ...d, coverLetter: e.target.value })} /></label>}
          {a.humanizer && <HumanizerNote h={a.humanizer} />}
          <label className="check"><input type="checkbox" checked={attachCv} onChange={(e) => setAttachCv(e.target.checked)} /><span>{t('assistant.attachCv')}</span></label>
          <div className="row">
            <button type="button" className="ghost" onClick={() => onDraft(a, notes)} disabled={busy === `draft-${a.id}`}>{t('assistant.redraft')}</button>
            <button type="button" className="ghost" onClick={() => onHumanize(a)} disabled={busy === `human-${a.id}`} title={t('assistant.humanizeHint')}>
              {busy === `human-${a.id}` ? t('assistant.working') : t('assistant.humanize')}
            </button>
            <button type="button" className="btn" disabled={!canSend || busy === `approve-${a.id}`} title={canSend ? undefined : t('assistant.google.needed')}
              onClick={() => onApprove(a, attachCv)}>{t('assistant.approve')}</button>
          </div>
        </div>
      )}

      {a.gmail && <p className="note ok"><a href={a.gmail.link} target="_blank" rel="noreferrer">{t('assistant.openDraft')}</a></p>}

      <label className="small">{t('assistant.status')}
        <select value={a.status} onChange={(e) => onStatus(a, e.target.value)}>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`assistant.statuses.${s}`)}</option>)}
        </select>
      </label>
    </article>
  );
}

/** Humanizer sonucu: kaç yapay ifade bulundu, kaçı düzeltildi, hangileri kaldı */
function HumanizerNote({ h }: { h: Humanizer }) {
  const { t } = useTranslation();
  if (!h.found) return <p className="note ok small">{t('assistant.humanizer.clean')}</p>;
  return (
    <div className={`note small ${h.remaining ? '' : 'ok'}`}>
      {h.rewritten
        ? t('assistant.humanizer.fixed', { found: h.found, fixed: h.found - h.remaining })
        : t(`assistant.humanizer.${h.reason ?? 'unsafe'}`, { found: h.found })}
      {h.remaining > 0 && (
        <ul className="quals">
          {h.tells.map((x) => <li key={x.key}>{x.label} ×{x.count}{x.examples.length ? `: ${x.examples.join(', ')}` : ''}</li>)}
        </ul>
      )}
    </div>
  );
}

export function DocUpload({ kind, doc, busy, disabled, onFile, onAttach, onUseLangs, onView, onDelete }: {
  kind: DocKind; doc: Doc<unknown> | undefined; busy: boolean; disabled: boolean;
  onFile: (f: File) => void; onAttach: (v: boolean) => void; onUseLangs: (l: Record<string, Cefr>) => void;
  onView: () => void; onDelete: () => void;
}) {
  const { t } = useTranslation();
  const ai = AI_DOC_KINDS.includes(kind);
  return (
    <div className="card stack">
      <div className="row between">
        <strong>{t(`assistant.cv.kinds.${kind}`)}</strong>
        <label className="btn ghost small" aria-busy={busy}>
          {busy ? t(ai ? 'assistant.cv.reading' : 'assistant.cv.saving') : doc ? t('assistant.cv.replace') : t('assistant.cv.upload')}
          <input type="file" accept="application/pdf" className="sr-only" disabled={disabled}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
        </label>
      </div>
      {doc ? (
        <>
          <div className="row between">
            <span className="muted small">{doc.filename} · {Math.round(doc.size / 1024)} KB · {String(doc.uploadedAt).slice(0, 10)}</span>
            <label className="check small"><input type="checkbox" checked={doc.attach} onChange={(e) => onAttach(e.target.checked)} /> {t('assistant.cv.attach')}</label>
          </div>
          <div className="row">
            <button type="button" className="btn ghost small" disabled={disabled} onClick={onView}>{t('assistant.cv.view')}</button>
            <button type="button" className="btn ghost small" disabled={disabled} onClick={onDelete}>{t('assistant.cv.delete')}</button>
          </div>
          {!ai && <p className="muted small">{t(`assistant.cv.why.${kind}`)}</p>}
          {kind === 'cv' && <CvSummary cv={doc.summary as CvProfile} onUseLangs={onUseLangs} />}
          {kind === 'transcript' && <TranscriptView tr={doc.summary as TranscriptSummary} />}
          {kind === 'studentCert' && <CertView sc={doc.summary as StudentCertSummary} />}
        </>
      ) : <p className="muted small">{t(`assistant.cv.why.${kind}`)}</p>}
    </div>
  );
}

function TranscriptView({ tr }: { tr: TranscriptSummary }) {
  const { t } = useTranslation();
  const graded = tr.courses.filter((c) => c.grade);
  return (
    <dl className="job-detail">
      <dt>{t('assistant.cv.program')}</dt><dd>{[tr.department, tr.school, tr.classYear ? t('assistant.cv.year', { n: tr.classYear }) : null].filter(Boolean).join(' · ') || '—'}</dd>
      <dt>{t('assistant.cv.gpa')}</dt><dd>{tr.gpa ? `${tr.gpa}${tr.gpaScale ? ` / ${tr.gpaScale}` : ''}` : '—'}{tr.creditsCompleted ? ` · ${tr.creditsCompleted} ${t('assistant.cv.credits')}` : ''}</dd>
      {tr.highlights.length > 0 && <><dt>{t('assistant.cv.highlights')}</dt><dd>{tr.highlights.join(', ')}</dd></>}
      {graded.length > 0 && <><dt>{t('assistant.cv.courses', { count: graded.length })}</dt><dd>
        <details><summary className="small">{t('assistant.cv.showCourses')}</summary>
          <ul className="small">{graded.map((c, i) => <li key={i}>{c.code ? `${c.code} ` : ''}{c.name} <span className="muted">({c.nameEn})</span> · <strong>{c.grade}</strong></li>)}</ul>
        </details></dd></>}
    </dl>
  );
}

function CertView({ sc }: { sc: StudentCertSummary }) {
  const { t } = useTranslation();
  return (
    <dl className="job-detail">
      <dt>{t('assistant.cv.status')}</dt>
      <dd>{sc.enrolled === false ? `✗ ${t('assistant.cv.notEnrolled')}` : sc.enrolled ? `✓ ${t('assistant.cv.enrolled')}` : '—'}{sc.term ? ` · ${sc.term}` : ''}</dd>
      <dt>{t('assistant.cv.program')}</dt><dd>{[sc.department, sc.school, sc.classYear ? t('assistant.cv.year', { n: sc.classYear }) : null].filter(Boolean).join(' · ') || '—'}</dd>
      {sc.studentNo && <><dt>{t('assistant.cv.studentNo')}</dt><dd>{sc.studentNo}</dd></>}
      {sc.issueDate && <><dt>{t('assistant.cv.issued')}</dt><dd>{sc.issueDate}</dd></>}
    </dl>
  );
}

function CvSummary({ cv, onUseLangs }: { cv: CvProfile; onUseLangs: (l: Record<string, Cefr>) => void }) {
  const { t } = useTranslation();
  const langs = Object.fromEntries((cv.languages ?? []).filter((l) => l.level).map((l) => [l.code.toLowerCase(), l.level as Cefr]));
  return (
        <dl className="job-detail">
          {cv.education.length > 0 && <><dt>{t('assistant.cv.education')}</dt><dd>{cv.education.map((e, i) => (
            <div key={i}>{[e.degree, e.field].filter(Boolean).join(', ')} · {e.school}{e.start || e.end ? ` (${e.start ?? '?'}–${e.end ?? '…'})` : ''}{e.gpa ? ` · GPA ${e.gpa}` : ''}</div>
          ))}</dd></>}
          {cv.experience.length > 0 && <><dt>{t('assistant.cv.experience')}</dt><dd>{cv.experience.map((x, i) => (
            <div key={i}><strong>{x.title}</strong> · {x.organisation}{x.start || x.end ? ` (${x.start ?? '?'}–${x.end ?? '…'})` : ''}<br /><span className="muted small">{x.summary}</span></div>
          ))}</dd></>}
          {cv.skills.length > 0 && <><dt>{t('assistant.cv.skills')}</dt><dd>{cv.skills.join(', ')}</dd></>}
          {cv.tools.length > 0 && <><dt>{t('assistant.cv.tools')}</dt><dd>{cv.tools.join(', ')}</dd></>}
          {cv.projects.length > 0 && <><dt>{t('assistant.cv.projects')}</dt><dd>{cv.projects.join(' · ')}</dd></>}
          {cv.languages.length > 0 && <><dt>{t('assistant.cv.languages')}</dt><dd>
            {cv.languages.map((l) => `${l.code.toUpperCase()}${l.level ? ` ${l.level === 'native' ? t('assistant.native') : l.level}` : ''}`).join(', ')}
            {Object.keys(langs).length > 0 && <> <button type="button" className="btn ghost small" onClick={() => onUseLangs(langs)}>{t('assistant.cv.useLangs')}</button></>}
          </dd></>}
        </dl>
  );
}
