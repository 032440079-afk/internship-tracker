import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../api';
import { useAuth } from '../auth';

// Faz 1'de yalnızca davet kodu üretimi (ilk halka için şart). Panelin geri kalanı Faz 10'da.
export default function Admin() {
  const { t } = useTranslation();
  const { isAdmin, user } = useAuth();
  const [count, setCount] = useState(5);
  const [uses, setUses] = useState(1);
  const [nonSchool, setNonSchool] = useState(false);
  const [note, setNote] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState('');

  if (user === undefined) return <p className="muted">{t('loading')}</p>;
  if (!isAdmin) return <p className="note error">{t('admin.noAccess')}</p>;

  async function create(e: FormEvent) {
    e.preventDefault(); setError('');
    try {
      const r = await call<{ codes: string[] }>('createInvites', { count, uses, allowNonSchool: nonSchool, note });
      setCodes(r.codes);
    } catch (err) { setError(t(errorKey(err))); }
  }

  return (
    <section className="narrow">
      <h1>{t('pages.admin')}</h1>
      <h2>{t('admin.invites')}</h2>
      <form className="stack" onSubmit={create}>
        <label>{t('admin.count')}<input type="number" min={1} max={100} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
        <label>{t('admin.uses')}<input type="number" min={1} max={1000} value={uses} onChange={(e) => setUses(Number(e.target.value))} /></label>
        <label className="check"><input type="checkbox" checked={nonSchool} onChange={(e) => setNonSchool(e.target.checked)} /><span>{t('admin.nonSchool')}</span></label>
        <label>{t('admin.note')}<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
        {error && <p className="note error">{error}</p>}
        <button className="btn">{t('admin.create')}</button>
      </form>
      {codes.length > 0 && (
        <div className="card">
          <h3>{t('admin.created')}</h3>
          <ul className="codes">{codes.map((c) => <li key={c}><code>{c}</code> <span className="muted small">{location.origin}/katil?kod={c}</span></li>)}</ul>
        </div>
      )}
    </section>
  );
}
