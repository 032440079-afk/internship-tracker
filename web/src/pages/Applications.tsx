import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../api';
import { AppCard, ConsentUpdate, Credits, useAssistant, type Application, type DraftResult } from './assistant/common';

/*
 * Başvurularım: ilan analizi (Erasmus+ uygunluğu + CV uyumu), e-posta/ön yazı taslağı ve kişinin kendi Gmail'inde
 * taslak. Eskiden admin'e özel /asistan sayfasının alt bölümüydü; 2026-12-06'dan beri bütün üyelerde.
 * İlan listesindeki "Claude ile başvur" linki formu doldurur (?url=); analiz kendiliğinden başlamaz, kredi onayla harcanır.
 */
export default function Applications() {
  const { t } = useTranslation();
  const { profile, reload, busy, error, setError, run } = useAssistant();
  const [params] = useSearchParams();
  const [apps, setApps] = useState<Application[]>([]);
  const [filter, setFilter] = useState<'all' | 'fit' | 'ask' | 'no'>('all');
  const [form, setForm] = useState({ url: params.get('url') ?? '', text: '', contactEmail: '', hostType: 'company' });

  useEffect(() => {
    call<Application[]>('assistantList').then(setApps).catch((e) => setError(t(errorKey(e))));
  }, [t, setError]);

  if (!profile) return error ? <p className="note error">{error}</p> : <p className="muted">{t('loading')}</p>;
  const canSend = profile.google.connected || profile.google.fallback;
  const patch = (id: string, p: Partial<Application>) => setApps((xs) => xs.map((a) => (a.id === id ? { ...a, ...p } : a)));

  async function analyze(e: FormEvent) {
    e.preventDefault();
    const r = await run('analyze', () => call<Omit<Application, 'draft' | 'gmail' | 'status' | 'hostType' | 'url'>>('assistantAnalyze', form));
    void reload();   // kalan kredi
    if (r) {
      setApps((xs) => [{ ...r, hostType: form.hostType as Application['hostType'], url: form.url, draft: null, gmail: null, status: 'analyzed' }, ...xs]);
      setForm({ ...form, url: '', text: '', contactEmail: '' });
    }
  }

  async function draft(a: Application, notes: string) {
    const r = await run(`draft-${a.id}`, () => call<DraftResult>('assistantDraft', { id: a.id, notes }));
    void reload();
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
      <h1>{t('pages.board')}</h1>
      <p className="muted">{t('assistant.lead')}</p>
      <Credits p={profile} />
      <ConsentUpdate p={profile} onDone={() => void reload()} />
      {error && <p className="note error">{error}</p>}
      {!profile.cvText && <p className="note">{t('assistant.needCv')} <Link to="/belgelerim">{t('pages.documents')} →</Link></p>}
      {!canSend && <p className="note small">{t('assistant.google.needed')} <Link to="/belgelerim">{t('assistant.google.connect')} →</Link></p>}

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
        <p className="muted small">{t('assistant.costHint')}</p>
      </form>

      <div className="row between">
        <h2>{t('assistant.list', { count: apps.length })}</h2>
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label={t('assistant.filter')}>
          {(['all', 'fit', 'ask', 'no'] as const).map((f) => <option key={f} value={f}>{t(`assistant.verdict.${f}`)}</option>)}
        </select>
      </div>
      {apps.length === 0 && <p className="muted">{t('assistant.empty')}</p>}

      {shown.map((a) => <AppCard key={a.id} a={a} busy={busy} canSend={canSend} onDraft={draft} onHumanize={humanize} onApprove={approve} onStatus={setStatus}
        onEdit={(d) => patch(a.id, { draft: d })} />)}
    </section>
  );
}
