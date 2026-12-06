import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Student } from '../auth';
import StudentEditor from './StudentEditor';

export default function StudentCard({ student, onConfirm }: { student: Student; onConfirm?: () => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(student.source === 'unknown');
  if (editing) {
    return (
      <div className="card">
        {student.source === 'unknown' && <p>{t('welcome.unknownDept')}</p>}
        <StudentEditor student={student} onDone={(saved) => { setEditing(false); if (saved) onConfirm?.(); }} />
      </div>
    );
  }
  return (
    <div className="card">
      <dl className="facts">
        <dt>{t('welcome.unit')}</dt><dd>{student.unit ?? '—'}</dd>
        <dt>{t('welcome.department')}</dt><dd>{student.department ?? '—'}</dd>
        <dt>{t('welcome.classYear')}</dt><dd>{student.classYear ? t('welcome.classN', { n: student.classYear }) : t('welcome.classUnknown')}</dd>
        <dt>{t('welcome.entry')}</dt><dd>{student.entryYear}</dd>
      </dl>
      <div className="row">
        <button type="button" className="ghost" onClick={() => setEditing(true)}>{t('welcome.fix')}</button>
        {onConfirm && <button type="button" className="btn" onClick={onConfirm}>{t('welcome.yes')}</button>}
      </div>
    </div>
  );
}
