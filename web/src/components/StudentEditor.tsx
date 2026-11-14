import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../api';
import type { Student } from '../auth';

interface Dept { code: string; unit: string; name: string }

export default function StudentEditor({ student, onDone }: { student: Student; onDone: (saved: boolean) => void }) {
  const { t } = useTranslation();
  const [depts, setDepts] = useState<Dept[]>([]);
  const [deptCode, setDeptCode] = useState(student.deptCode);
  const [classYear, setClassYear] = useState(student.classYear || 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    call<{ departments: Dept[] }>('schoolDepartments').then((r) => setDepts(r.departments)).catch((e) => setError(t(errorKey(e))));
  }, [t]);

  const groups = useMemo(() => {
    const m = new Map<string, Dept[]>();
    depts.forEach((d) => m.set(d.unit, [...(m.get(d.unit) ?? []), d]));
    return [...m.entries()];
  }, [depts]);
  const known = depts.some((d) => d.code === deptCode);

  async function save() {
    setBusy(true); setError('');
    try {
      await call('updateStudentInfo', { ...(deptCode !== student.deptCode ? { deptCode } : {}), classYear });
      onDone(true);
    } catch (e) {
      setError(t(errorKey(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <label>
        {t('welcome.pick')}
        <select value={known ? deptCode : ''} onChange={(e) => setDeptCode(e.target.value)}>
          {!known && <option value="" disabled>—</option>}
          {groups.map(([unit, list]) => (
            <optgroup key={unit} label={unit}>
              {list.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label>
        {t('welcome.classYear')}
        <select value={classYear} onChange={(e) => setClassYear(Number(e.target.value))}>
          {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{t('welcome.classN', { n })}</option>)}
        </select>
      </label>
      <p className="muted small">{t('welcome.fixNote')}</p>
      {error && <p className="note error" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="ghost" onClick={() => onDone(false)}>{t('welcome.cancel')}</button>
        <button type="button" className="btn" onClick={save} disabled={busy || !known}>{busy ? t('welcome.saving') : t('welcome.save')}</button>
      </div>
    </div>
  );
}
