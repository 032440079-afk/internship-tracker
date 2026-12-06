import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../api';
import { useAuth } from '../auth';

// Başvuru asistanı: şimdilik yalnızca kurucu (admin) kullanır. Kararlar sunucuda (worker/src/apply/criteria.ts);
// bu sayfa yalnızca gösterir ve kullanıcının onayını alır. Hiçbir e-posta onaysız gitmez: onay Gmail'de taslak açar.

type Check = 'pass' | 'info' | 'warn' | 'fail';
interface Reason { code: string; check: Check; text: string; weight?: number }
interface Requirement { text: string; kind: 'must' | 'nice'; status: 'met' | 'partial' | 'missing'; evidence: string | null }
type Cefr = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
interface Criteria {
  availableFrom: string; availableTo: string; languages: Record<string, Cefr>;
  degreeLevel: 'bachelor' | 'master' | 'phd'; fields: string[]; citizenship: string;
}
interface Application {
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
interface CvProfile {
  name: string | null;
  education: { school: string; degree: string | null; field: string | null; start: string | null; end: string | null; gpa: string | null }[];
  experience: { title: string; organisation: string; start: string | null; end: string | null; summary: string }[];
  skills: string[]; tools: string[]; languages: { code: string; level: Cefr | null }[]; projects: string[];
  department?: string | null; degreeLevel?: Criteria['degreeLevel'] | null; fields?: string[]; citizenship?: string | null;
  contact?: { email: string | null; phone: string | null; linkedin: string | null };
}
interface TranscriptSummary {
  school: string | null; department: string | null; degreeLevel: Criteria['degreeLevel'] | null; gpa: string | null; gpaScale: number | null;
  creditsCompleted: number | null; classYear: number | null; highlights: string[];
  courses: { code: string | null; name: string; nameEn: string; grade: string | null; credits: number | null }[];
}
interface StudentCertSummary {
  name: string | null; school: string | null; department: string | null; degreeLevel: Criteria['degreeLevel'] | null;
  studentNo: string | null; classYear: number | null; enrolled: boolean | null; issueDate: string | null; term: string | null;
}
type DocKind = 'cv' | 'transcript' | 'studentCert';
const DOC_KINDS: DocKind[] = ['cv', 'transcript', 'studentCert'];
interface Doc<S> { filename: string; size: number; uploadedAt: string; summary: S; attach: boolean }
interface Docs { cv?: Doc<CvProfile>; transcript?: Doc<TranscriptSummary>; studentCert?: Doc<StudentCertSummary> }
interface Profile {
  cvText: string; facts: string; signature: string; name: string; department: string; cvDriveConfigured: boolean; criteria: Criteria;
  docs: Docs;
}
const DOC_MAX = 4 * 1024 * 1024; // sunucudaki CV_MAX_BYTES ile aynı
const fileToBase64 = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] ?? '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(f);
});

// Dil listesi düz metin olarak düzenlenir: "en:C1, de:A2"
const langsToText = (l: Record<string, Cefr>) => Object.entries(l).map(([k, v]) => `${k}:${v}`).join(', ');
function textToLangs(s: string): Record<string, Cefr> {
  const out: Record<string, Cefr> = {};
  for (const part of s.split(/[,;\n]/)) {
    const m = part.trim().match(/^([a-zA-Z]{2})\s*[:=]?\s*(A1|A2|B1|B2|C1|C2)$/i);
    if (m) out[m[1].toLowerCase()] = m[2].toUpperCase() as Cefr;
  }
  return out;
}
const fitClass = (n: number) => (n >= 70 ? 'b-hi' : n >= 40 ? 'b-mid' : 'b-lo');

const STATUSES = ['analyzed', 'drafted', 'approved', 'sent', 'replied', 'accepted', 'rejected', 'skipped'];
const ICON: Record<Check, string> = { pass: '✓', info: 'i', warn: '!', fail: '✗' };
const REQ_ICON = { met: '✓', partial: '~', missing: '✗' } as const;
// Humanizer: taslaktaki yapay zekâ izleri (sunucu sayar, Sonnet düzeltir)
interface Humanizer { found: number; remaining: number; rewritten: boolean; tells: { key: string; label: string; count: number; examples: string[] }[]; reason?: 'ai_error' | 'unsafe' | 'no_gain' }
type DraftResult = { to: string; subject: string; body: string; coverLetter: string; humanizer?: Humanizer };

export default function Assistant() {
  const { t } = useTranslation();
  const { isAdmin, user } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [apps, setApps] = useState<Application[]>([]);
  const [filter, setFilter] = useState<'all' | 'fit' | 'ask' | 'no'>('all');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  // İlan listesindeki "Claude ile başvur" linki doldurur (?url=); analiz kendiliğinden başlamaz, AI harcaması onayla olur
  const [params] = useSearchParams();
  const [langText, setLangText] = useState('');
  const [fieldText, setFieldText] = useState('');
  const [saved, setSaved] = useState('');
  const [docNote, setDocNote] = useState('');
  const [form, setForm] = useState({ url: params.get('url') ?? '', text: '', contactEmail: '', hostType: 'company' });

  useEffect(() => {
    if (!isAdmin) return;
    void (async () => {
      try {
        const p = await call<Profile>('assistantProfileGet');
        setProfile(p);
        setLangText(langsToText(p.criteria.languages));
        setFieldText(p.criteria.fields.join(', '));
        setApps(await call<Application[]>('assistantList'));
      } catch (e) { setError(t(errorKey(e))); }
    })();
  }, [isAdmin, t]);

  if (user === undefined) return <p className="muted">{t('loading')}</p>;
  if (!isAdmin) return <p className="note error">{t('admin.noAccess')}</p>;

  async function run<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(key); setError('');
    try { return await fn(); } catch (e) { setError(t(errorKey(e))); return undefined; } finally { setBusy(''); }
  }
  const patch = (id: string, p: Partial<Application>) => setApps((xs) => xs.map((a) => (a.id === id ? { ...a, ...p } : a)));

  /*
   * PDF yükleme (CV, transkript, öğrenci belgesi): sunucu okur (Haiku), özeti profile yazar, PDF'i taslak eki için
   * saklar. Ardından form belgede yazanla doldurulur; olmayan alan olduğu gibi kalır. Kaydet'e basılana dek yalnızca
   * ekranda: kişi istediğini değiştirip kaydeder.
   */
  async function uploadDoc(kind: DocKind, f: File) {
    if (!profile) return;
    if (f.type !== 'application/pdf') { setError(t('assistant.cv.notPdf')); return; }
    if (f.size > DOC_MAX) { setError(t('assistant.cv.tooLarge')); return; }
    setBusy(`doc-${kind}`); setError(''); setDocNote('');
    try {
      const r = await call<{ kind: DocKind; doc: Doc<unknown>; cvText?: string }>('assistantDocUpload', { kind, filename: f.name, data: await fileToBase64(f) });
      const filled: string[] = [];
      const next: Profile = { ...profile, docs: { ...profile.docs, [kind]: r.doc }, cvDriveConfigured: profile.cvDriveConfigured || kind === 'cv' };
      if (r.cvText !== undefined) next.cvText = r.cvText;
      const crit = { ...profile.criteria };
      const setText = (k: 'name' | 'department', v: string | null | undefined, label: string) => {
        if (v?.trim()) { next[k] = v.trim(); filled.push(label); }
      };
      const setDegree = (d: Criteria['degreeLevel'] | null | undefined) => { if (d) { crit.degreeLevel = d; filled.push(t('assistant.degree')); } };
      if (kind === 'cv') {
        const cv = r.doc.summary as CvProfile;
        setText('name', cv.name, t('assistant.name'));
        setText('department', cv.department ?? cv.education[0]?.field, t('assistant.department'));
        setDegree(cv.degreeLevel);
        if (cv.citizenship) { crit.citizenship = cv.citizenship.toUpperCase(); filled.push(t('assistant.citizenship')); }
        const langs = Object.fromEntries(cv.languages.filter((l) => l.level).map((l) => [l.code.toLowerCase(), l.level as Cefr]));
        if (Object.keys(langs).length) { setLangText(langsToText({ ...textToLangs(langText), ...langs })); filled.push(t('assistant.languages')); }
        if (cv.fields?.length) { setFieldText(cv.fields.join(', ')); filled.push(t('assistant.fields')); }
        // İmza kişiye özeldir: yalnızca boşsa CV'den kurulur
        if (!profile.signature.trim() && next.name) {
          const c = cv.contact;
          next.signature = [next.name, [next.department, cv.education[0]?.school].filter(Boolean).join(', '), [c?.email, c?.phone].filter(Boolean).join(' · '), c?.linkedin]
            .filter(Boolean).join('\n');
          filled.push(t('assistant.signature'));
        }
      } else {
        // Transkript ve öğrenci belgesi resmi belgedir: bölüm ve derece onlardan gelir (CV'deki yazımı ezer)
        const d = r.doc.summary as TranscriptSummary | StudentCertSummary;
        if ('name' in d) setText('name', next.name ? null : d.name, t('assistant.name'));
        setText('department', d.department, t('assistant.department'));
        setDegree(d.degreeLevel);
      }
      next.criteria = crit;
      setProfile(next);
      setDocNote(filled.length ? t('assistant.cv.filled', { fields: [...new Set(filled)].join(', ') }) : t('assistant.cv.read'));
    } catch (e) { setError(t(errorKey(e))); } finally { setBusy(''); }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    const criteria = { ...profile.criteria, languages: textToLangs(langText), fields: fieldText.split(',').map((f) => f.trim()).filter(Boolean) };
    const attach = Object.fromEntries(DOC_KINDS.filter((k) => profile.docs[k]).map((k) => [k, profile.docs[k]!.attach]));
    const r = await run('profile', () => call<{ rescored: number }>('assistantProfileSave', { ...profile, criteria, attach }));
    if (r) {
      setSaved(t('assistant.saved', { count: r.rescored }));
      setApps(await call<Application[]>('assistantList'));
    }
  }

  async function analyze(e: FormEvent) {
    e.preventDefault();
    const r = await run('analyze', () => call<Omit<Application, 'draft' | 'gmail' | 'status' | 'hostType' | 'url'>>('assistantAnalyze', form));
    if (r) {
      setApps((xs) => [{ ...r, hostType: form.hostType as Application['hostType'], url: form.url, draft: null, gmail: null, status: 'analyzed' }, ...xs]);
      setForm({ ...form, url: '', text: '', contactEmail: '' });
    }
  }

  async function draft(a: Application, notes: string) {
    const r = await run(`draft-${a.id}`, () => call<DraftResult>('assistantDraft', { id: a.id, notes }));
    if (r) {
      const { humanizer, ...d } = r;
      patch(a.id, { draft: d, humanizer: humanizer ?? null, status: 'drafted' });
    }
  }

  async function humanize(a: Application) {
    if (!a.draft) return;
    const current = a.draft;
    const r = await run(`human-${a.id}`, () => call<Omit<DraftResult, 'to'>>('assistantHumanize', { id: a.id, ...current }));
    if (r) {
      const { humanizer, ...d } = r;
      patch(a.id, { draft: { ...current, ...d }, humanizer: humanizer ?? null });
    }
  }

  async function approve(a: Application, attachCv: boolean) {
    if (!a.draft) return;
    const r = await run(`approve-${a.id}`, () => call<{ draftId: string; link: string }>('assistantApprove', { id: a.id, ...a.draft, attachCv }));
    if (r) { patch(a.id, { gmail: r, status: 'approved' }); window.open(r.link, '_blank', 'noopener'); }
  }

  async function setStatus(a: Application, status: string) {
    const r = await run(`status-${a.id}`, () => call('assistantSetStatus', { id: a.id, status }));
    if (r) patch(a.id, { status });
  }

  const shown = apps.filter((a) => filter === 'all' || a.eligibility.verdict === filter);

  return (
    <section className="stack-lg">
      <h1>{t('pages.assistant')}</h1>
      <p className="muted">{t('assistant.lead')}</p>
      {error && <p className="note error">{error}</p>}

      <details className="card">
        <summary><strong>{t('assistant.profile')}</strong> <span className="muted small">{profile?.cvText ? t('assistant.cvReady') : t('assistant.cvMissing')}</span></summary>
        {profile && (
          <form className="stack" onSubmit={saveProfile}>
            <label>{t('assistant.name')}<input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
            <label>{t('assistant.department')}<input value={profile.department} onChange={(e) => setProfile({ ...profile, department: e.target.value })} /></label>
            <fieldset className="consent stack">
              <legend>{t('assistant.cv.title')}</legend>
              <p className="muted small">{t('assistant.cv.hint')}</p>
              {DOC_KINDS.map((k) => (
                <DocUpload key={k} kind={k} doc={profile.docs[k]} busy={busy === `doc-${k}`} disabled={busy.startsWith('doc-')}
                  onFile={(f) => uploadDoc(k, f)}
                  onAttach={(v) => setProfile({ ...profile, docs: { ...profile.docs, [k]: { ...profile.docs[k]!, attach: v } } })}
                  onUseLangs={(l) => setLangText(langsToText({ ...textToLangs(langText), ...l }))} />
              ))}
              {docNote && <p className="note ok">{docNote}</p>}
            </fieldset>
            <label>{t('assistant.cvText')}<textarea rows={10} value={profile.cvText} onChange={(e) => setProfile({ ...profile, cvText: e.target.value })} /></label>
            <label>{t('assistant.facts')}<textarea rows={6} value={profile.facts} placeholder={t('assistant.factsHint')} onChange={(e) => setProfile({ ...profile, facts: e.target.value })} /></label>
            <label>{t('assistant.signature')}<textarea rows={4} value={profile.signature} onChange={(e) => setProfile({ ...profile, signature: e.target.value })} /></label>
            <fieldset className="consent">
              <legend>{t('assistant.criteria')}</legend>
              <p className="muted small">{t('assistant.criteriaHint')}</p>
              <div className="row between">
                <label>{t('assistant.availableFrom')}<input type="date" value={profile.criteria.availableFrom}
                  onChange={(e) => setProfile({ ...profile, criteria: { ...profile.criteria, availableFrom: e.target.value } })} /></label>
                <label>{t('assistant.availableTo')}<input type="date" value={profile.criteria.availableTo}
                  onChange={(e) => setProfile({ ...profile, criteria: { ...profile.criteria, availableTo: e.target.value } })} /></label>
              </div>
              <label>{t('assistant.languages')}<input value={langText} placeholder="tr:C2, en:C1, de:A2" onChange={(e) => setLangText(e.target.value)} /></label>
              <div className="row between">
                <label>{t('assistant.degree')}
                  <select value={profile.criteria.degreeLevel}
                    onChange={(e) => setProfile({ ...profile, criteria: { ...profile.criteria, degreeLevel: e.target.value as Criteria['degreeLevel'] } })}>
                    {(['bachelor', 'master', 'phd'] as const).map((d) => <option key={d} value={d}>{t(`assistant.degrees.${d}`)}</option>)}
                  </select>
                </label>
                <label>{t('assistant.citizenship')}<input value={profile.criteria.citizenship} maxLength={2}
                  onChange={(e) => setProfile({ ...profile, criteria: { ...profile.criteria, citizenship: e.target.value.toUpperCase() } })} /></label>
              </div>
              <label>{t('assistant.fields')}<textarea rows={2} value={fieldText} onChange={(e) => setFieldText(e.target.value)} /></label>
            </fieldset>
            <p className="muted small">{profile.cvDriveConfigured ? t('assistant.driveOk') : t('assistant.driveMissing')}</p>
            {saved && <p className="note ok">{saved}</p>}
            <button className="btn" disabled={busy === 'profile'}>{t('assistant.save')}</button>
          </form>
        )}
      </details>

      <form className="card stack" onSubmit={analyze}>
        <h2>{t('assistant.new')}</h2>
        <label>{t('assistant.hostType')}
          <select value={form.hostType} onChange={(e) => setForm({ ...form, hostType: e.target.value })}>
            <option value="company">{t('assistant.company')}</option>
            <option value="lab">{t('assistant.lab')}</option>
          </select>
        </label>
        <label>{t('assistant.url')}<input type="url" value={form.url} placeholder="https://" onChange={(e) => setForm({ ...form, url: e.target.value })} /></label>
        <label>{t('assistant.text')}<textarea rows={5} value={form.text} placeholder={t('assistant.textHint')} onChange={(e) => setForm({ ...form, text: e.target.value })} /></label>
        <label>{t('assistant.contact')}<input type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} /></label>
        <button className="btn" disabled={busy === 'analyze'}>{busy === 'analyze' ? t('assistant.working') : t('assistant.analyze')}</button>
      </form>

      <div className="row between">
        <h2>{t('assistant.list', { count: apps.length })}</h2>
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label={t('assistant.filter')}>
          {(['all', 'fit', 'ask', 'no'] as const).map((f) => <option key={f} value={f}>{t(`assistant.verdict.${f}`)}</option>)}
        </select>
      </div>

      {shown.map((a) => <AppCard key={a.id} a={a} busy={busy} onDraft={draft} onHumanize={humanize} onApprove={approve} onStatus={setStatus}
        onEdit={(d) => patch(a.id, { draft: d })} />)}
    </section>
  );
}

function AppCard({ a, busy, onDraft, onHumanize, onApprove, onStatus, onEdit }: {
  a: Application; busy: string;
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
              {busy === `human-${a.id}` ? t('assistant.working') : `✍ ${t('assistant.humanize')}`}
            </button>
            <button type="button" className="btn" disabled={busy === `approve-${a.id}`} onClick={() => onApprove(a, attachCv)}>{t('assistant.approve')}</button>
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
  if (!h.found) return <p className="note ok small">✍ {t('assistant.humanizer.clean')}</p>;
  return (
    <div className={`note small ${h.remaining ? '' : 'ok'}`}>
      ✍ {h.rewritten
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

function DocUpload({ kind, doc, busy, disabled, onFile, onAttach, onUseLangs }: {
  kind: DocKind; doc: Doc<unknown> | undefined; busy: boolean; disabled: boolean;
  onFile: (f: File) => void; onAttach: (v: boolean) => void; onUseLangs: (l: Record<string, Cefr>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="card stack">
      <div className="row between">
        <strong>{t(`assistant.cv.kinds.${kind}`)}</strong>
        <label className="btn ghost small" aria-busy={busy}>
          {busy ? t('assistant.cv.reading') : doc ? t('assistant.cv.replace') : t('assistant.cv.upload')}
          <input type="file" accept="application/pdf" className="sr-only" disabled={disabled}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
        </label>
      </div>
      {doc ? (
        <>
          <div className="row between">
            <span className="muted small">📄 {doc.filename} · {Math.round(doc.size / 1024)} KB · {String(doc.uploadedAt).slice(0, 10)}</span>
            <label className="check small"><input type="checkbox" checked={doc.attach} onChange={(e) => onAttach(e.target.checked)} /> {t('assistant.cv.attach')}</label>
          </div>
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
            {cv.languages.map((l) => `${l.code.toUpperCase()}${l.level ? ` ${l.level}` : ''}`).join(', ')}
            {Object.keys(langs).length > 0 && <> <button type="button" className="btn ghost small" onClick={() => onUseLangs(langs)}>{t('assistant.cv.useLangs')}</button></>}
          </dd></>}
        </dl>
  );
}
