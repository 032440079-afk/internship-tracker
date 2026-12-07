import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../api';
import {
  AI_DOC_KINDS, ConsentUpdate, Credits, DOC_KINDS, DOC_MAX, DocUpload, fileToBase64, langsToText, textToLangs, useAssistant,
  type Criteria, type CvProfile, type Doc, type DocKind, type Cefr, type Profile, type StudentCertSummary, type TranscriptSummary,
} from './assistant/common';

/*
 * Belgelerim: CV, transkript, öğrenci belgesi, noter onaylı zorunlu staj belgesi; başvurularda kullanılan bilgiler ve uygunluk ölçütleri; Gmail bağlantısı.
 * Eskiden admin'e özel /asistan sayfasının üst bölümüydü; 2026-12-06'dan beri bütün üyelerde.
 */
export default function Documents() {
  const { t } = useTranslation();
  const { profile, setProfile, reload, busy, setBusy, error, setError, run } = useAssistant();
  const [params, setParams] = useSearchParams();
  const [langText, setLangText] = useState('');
  const [fieldText, setFieldText] = useState('');
  const [saved, setSaved] = useState('');
  const [docNote, setDocNote] = useState('');
  // Google izin ekranından dönüş: /belgelerim?google=ok|denied|scope|failed
  const [googleNote] = useState(() => params.get('google') ?? '');

  useEffect(() => {
    if (params.has('google')) setParams({}, { replace: true });
  }, [params, setParams]);
  useEffect(() => {
    if (!profile) return;
    setLangText(langsToText(profile.criteria.languages, t('assistant.native')));
    setFieldText(profile.criteria.fields.join(', '));
    // Yalnızca ilk yüklemede: sonraki düzenlemeler formda kalır
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile === null]);

  if (!profile) return error ? <p className="note error">{error}</p> : <p className="muted">{t('loading')}</p>;

  /*
   * PDF yükleme: sunucu okur (Haiku), özeti profile yazar, PDF'i taslak eki için saklar. Ardından form belgede
   * yazanla doldurulur; olmayan alan olduğu gibi kalır. Kaydet'e basılana dek yalnızca ekranda.
   */
  async function uploadDoc(p: Profile, kind: DocKind, f: File) {
    if (f.type !== 'application/pdf') { setError(t('assistant.cv.notPdf')); return; }
    if (f.size > DOC_MAX) { setError(t('assistant.cv.tooLarge')); return; }
    setBusy(`doc-${kind}`); setError(''); setDocNote('');
    try {
      const r = await call<{ kind: DocKind; doc: Doc<unknown>; cvText?: string }>('assistantDocUpload', { kind, filename: f.name, data: await fileToBase64(f) });
      const filled: string[] = [];
      const next: Profile = { ...p, docs: { ...p.docs, [kind]: r.doc }, cvDriveConfigured: p.cvDriveConfigured || kind === 'cv' };
      if (r.cvText !== undefined) next.cvText = r.cvText;
      // AI'a gitmeyen belge (staj belgesi) okunmaz: yalnızca saklandı
      if (!AI_DOC_KINDS.includes(kind)) { setProfile(next); setDocNote(t('assistant.cv.stored')); return; }
      const crit = { ...p.criteria };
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
        if (Object.keys(langs).length) { setLangText(langsToText({ ...textToLangs(langText), ...langs }, t('assistant.native'))); filled.push(t('assistant.languages')); }
        if (cv.fields?.length) { setFieldText(cv.fields.join(', ')); filled.push(t('assistant.fields')); }
        // İmza kişiye özeldir: yalnızca boşsa CV'den kurulur
        if (!p.signature.trim() && next.name) {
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

  /** Saklanan PDF'i yeni sekmede açar; sunucudan yalnızca istenince gelir (okuma kotası) */
  async function viewDoc(kind: DocKind) {
    // Sekme tıklamayla hemen açılır; yoksa açılır pencere engelleyicisi await sonrasını engeller
    const tab = window.open('', '_blank');
    const r = await run(`doc-${kind}`, () => call<{ filename: string; data: string }>('assistantDocGet', { kind }));
    if (!r) { tab?.close(); return; }
    const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    if (tab) tab.location.href = url;
    // Açılır pencere engellendiyse sayfadan çıkmadan indirilir
    else Object.assign(document.createElement('a'), { href: url, download: r.filename }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function deleteDoc(p: Profile, kind: DocKind) {
    if (!window.confirm(t('assistant.cv.deleteConfirm', { kind: t(`assistant.cv.kinds.${kind}`) }))) return;
    if (!(await run(`doc-${kind}`, () => call('assistantDocDelete', { kind })))) return;
    const docs = { ...p.docs };
    delete docs[kind];
    setProfile({ ...p, docs, cvDriveConfigured: kind === 'cv' ? false : p.cvDriveConfigured });
    setDocNote(t('assistant.cv.deleted'));
  }

  async function saveProfile(e: FormEvent, p: Profile) {
    e.preventDefault();
    const criteria = { ...p.criteria, languages: textToLangs(langText), fields: fieldText.split(',').map((f) => f.trim()).filter(Boolean) };
    const attach = Object.fromEntries(DOC_KINDS.filter((k) => p.docs[k]).map((k) => [k, p.docs[k]!.attach]));
    const r = await run('profile', () => call<{ rescored: number }>('assistantProfileSave', { ...p, criteria, attach }));
    if (r) setSaved(t('assistant.saved', { count: r.rescored }));
  }

  async function connectGoogle() {
    const r = await run('google', () => call<{ url: string }>('googleAuthUrl'));
    if (r) window.location.assign(r.url);
  }
  async function disconnectGoogle() {
    if (await run('google', () => call('googleDisconnect'))) await reload();
  }

  const p = profile;
  const g = p.google;
  return (
    <section className="stack-lg">
      <h1>{t('pages.documents')}</h1>
      <p className="muted">{t('assistant.documentsLead')}</p>
      <Credits p={p} />
      <ConsentUpdate p={p} onDone={() => void reload()} />
      {error && <p className="note error">{error}</p>}

      <section className="card stack">
        <h2>{t('assistant.google.title')}</h2>
        {googleNote && <p className={`note ${googleNote === 'ok' ? 'ok' : 'error'}`}>{t(`assistant.google.result.${googleNote}`, { defaultValue: t('assistant.google.result.failed') })}</p>}
        <p className="muted small">{t('assistant.google.why')}</p>
        {g.connected ? (
          <div className="row between">
            <span>✓ {t('assistant.google.connected', { email: g.email ?? '—' })}</span>
            <button type="button" className="ghost" disabled={busy === 'google'} onClick={disconnectGoogle}>{t('assistant.google.disconnect')}</button>
          </div>
        ) : g.available ? (
          <button type="button" className="btn" disabled={busy === 'google'} onClick={connectGoogle}>{t('assistant.google.connect')}</button>
        ) : (
          <p className="muted small">{g.fallback ? t('assistant.google.fallback') : t('assistant.google.unavailable')}</p>
        )}
      </section>

      <form className="card stack" onSubmit={(e) => saveProfile(e, p)}>
        <h2>{t('assistant.profile')} <span className="muted small">{p.cvText ? t('assistant.cvReady') : t('assistant.cvMissing')}</span></h2>
        <fieldset className="consent stack">
          <legend>{t('assistant.cv.title')}</legend>
          <p className="muted small">{t('assistant.cv.hint')}</p>
          <p className="muted small">{t('assistant.cv.aiNotice')}</p>
          {DOC_KINDS.map((k) => (
            <DocUpload key={k} kind={k} doc={p.docs[k]} busy={busy === `doc-${k}`} disabled={busy.startsWith('doc-')}
              onFile={(f) => uploadDoc(p, k, f)}
              onAttach={(v) => setProfile({ ...p, docs: { ...p.docs, [k]: { ...p.docs[k]!, attach: v } } })}
              onUseLangs={(l) => setLangText(langsToText({ ...textToLangs(langText), ...l }, t('assistant.native')))}
              onView={() => void viewDoc(k)} onDelete={() => void deleteDoc(p, k)} />
          ))}
          {docNote && <p className="note ok">{docNote}</p>}
        </fieldset>
        <label>{t('assistant.name')}<input value={p.name} onChange={(e) => setProfile({ ...p, name: e.target.value })} /></label>
        <label>{t('assistant.department')}<input value={p.department} onChange={(e) => setProfile({ ...p, department: e.target.value })} /></label>
        <label>{t('assistant.cvText')}<textarea rows={10} value={p.cvText} onChange={(e) => setProfile({ ...p, cvText: e.target.value })} /></label>
        <label>{t('assistant.facts')}<textarea rows={6} value={p.facts} placeholder={t('assistant.factsHint')} onChange={(e) => setProfile({ ...p, facts: e.target.value })} /></label>
        <label>{t('assistant.signature')}<textarea rows={4} value={p.signature} onChange={(e) => setProfile({ ...p, signature: e.target.value })} /></label>
        <fieldset className="consent">
          <legend>{t('assistant.criteria')}</legend>
          <p className="muted small">{t('assistant.criteriaHint')}</p>
          <div className="row between">
            <label>{t('assistant.availableFrom')}<input type="date" value={p.criteria.availableFrom}
              onChange={(e) => setProfile({ ...p, criteria: { ...p.criteria, availableFrom: e.target.value } })} /></label>
            <label>{t('assistant.availableTo')}<input type="date" value={p.criteria.availableTo}
              onChange={(e) => setProfile({ ...p, criteria: { ...p.criteria, availableTo: e.target.value } })} /></label>
          </div>
          <label>{t('assistant.deadline')}<input type="date" value={p.deadline} onChange={(e) => setProfile({ ...p, deadline: e.target.value })} /></label>
          <label>{t('assistant.languages')}<input value={langText} placeholder={t('assistant.languagesHint')} onChange={(e) => setLangText(e.target.value)} /></label>
          <div className="row between">
            <label>{t('assistant.degree')}
              <select value={p.criteria.degreeLevel}
                onChange={(e) => setProfile({ ...p, criteria: { ...p.criteria, degreeLevel: e.target.value as Criteria['degreeLevel'] } })}>
                {(['bachelor', 'master', 'phd'] as const).map((d) => <option key={d} value={d}>{t(`assistant.degrees.${d}`)}</option>)}
              </select>
            </label>
            <label>{t('assistant.citizenship')}<input value={p.criteria.citizenship} maxLength={2}
              onChange={(e) => setProfile({ ...p, criteria: { ...p.criteria, citizenship: e.target.value.toUpperCase() } })} /></label>
          </div>
          <label>{t('assistant.fields')}<textarea rows={2} value={fieldText} onChange={(e) => setFieldText(e.target.value)} /></label>
        </fieldset>
        <p className="muted small">{p.cvDriveConfigured ? t('assistant.driveOk') : t('assistant.driveMissing')}</p>
        {saved && <p className="note ok">{saved}</p>}
        <button className="btn" disabled={busy === 'profile'}>{t('assistant.save')}</button>
      </form>
    </section>
  );
}
