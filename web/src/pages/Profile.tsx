import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { firebase } from '../firebase';
import { call, errorKey } from '../api';
import { useAuth } from '../auth';
import StudentCard from '../components/StudentCard';
import AccountSettings from '../components/AccountSettings';

export default function Profile() {
  const { t } = useTranslation();
  const { user, profile, signOut } = useAuth();
  const nav = useNavigate();
  const [left, setLeft] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    let unsub = () => {};
    firebase().then(({ db }) => {
      unsub = onSnapshot(query(collection(db, 'invites'), where('ownerUid', '==', user.uid)),
        (s) => setLeft(s.docs.reduce((n, d) => n + (d.get('disabled') ? 0 : (d.get('usesLeft') as number)), 0)));
    });
    return () => unsub();
  }, [user]);

  if (!profile) return null;
  const link = `${location.origin}/katil?kod=${profile.myInviteCode}`;

  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* pano izni yok */ }
    void call('track', { name: 'invite_link_copied' }).catch(() => {});
  }

  async function remove() {
    setDeleting(true); setError('');
    try {
      await call('deleteAccount', { confirm: true });
      await signOut();
      nav('/', { replace: true });
    } catch (e) {
      setError(t(errorKey(e))); setDeleting(false);
    }
  }

  return (
    <section className="stack-lg">
      <h1>{t('pages.profile')}</h1>
      <p className="muted">{profile.email}</p>

      {profile.student && (
        <div>
          <h2>{t('profile.student')}</h2>
          <StudentCard student={profile.student} />
        </div>
      )}

      <div>
        <h2>{t('profile.credits')}</h2>
        <div className="stats">
          <div className="stat"><b>{profile.credits.jobs}</b><span>{t('profile.creditJobs')}</span></div>
          <div className="stat"><b>{profile.credits.coverLetters}</b><span>{t('profile.creditCover')}</span></div>
          <div className="stat"><b>{profile.credits.ats}</b><span>{t('profile.creditAts')}</span></div>
        </div>
        <p className="muted small">{t('profile.creditsNote')}</p>
      </div>

      <div>
        <h2>{t('profile.invite')}</h2>
        <div className="card">
          <code className="link">{link}</code>
          <div className="row between">
            <span className="muted">{left !== null && t('profile.inviteLeft', { n: left })}</span>
            <button className="btn" onClick={copy} disabled={left === 0}>{copied ? t('profile.copied') : t('profile.copy')}</button>
          </div>
        </div>
      </div>

      <AccountSettings />

      <div className="card danger">
        <h2>{t('profile.danger')}</h2>
        <p>{t('profile.deleteLead')}</p>
        <label>{t('profile.deleteType')}<input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></label>
        {error && <p className="note error" role="alert">{error}</p>}
        <button className="btn red" disabled={deleting || confirmText.trim().toLocaleUpperCase('tr') !== t('profile.deleteWord')} onClick={remove}>
          {deleting ? t('profile.deleting') : t('profile.delete')}
        </button>
      </div>
    </section>
  );
}
