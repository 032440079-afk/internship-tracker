import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { call } from '../api';
import { useAuth } from '../auth';
import StudentCard from '../components/StudentCard';

export default function Welcome() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const nav = useNavigate();
  const done = async () => {
    if (profile?.student && !profile.student.confirmed) await call('updateStudentInfo', {}).catch(() => {});
    nav('/profil', { replace: true });
  };
  return (
    <section className="narrow">
      <h1>{t('welcome.title')}</h1>
      {profile?.student ? (
        <>
          <p className="muted">{t('welcome.lead')}</p>
          <StudentCard student={profile.student} onConfirm={done} />
        </>
      ) : (
        <button className="btn" onClick={done}>{t('welcome.yes')}</button>
      )}
    </section>
  );
}
