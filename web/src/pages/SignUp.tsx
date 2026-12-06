import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';
import { firebase } from '../firebase';
import { useAuth } from '../auth';
import { keys, remember } from '../storage';
import { authErrorKey, isEmail, isSchoolEmail, passwordProblem } from './SignIn';

/*
 * Üye olma: e-posta + şifre ile hesap açılır ve doğrulama e-postası gider. Davet kodu ve açık rıza bir sonraki
 * adımda (/katil); sunucu katılmayı yalnızca doğrulanmış e-postaya izin verir (requireVerified).
 */
export default function SignUp() {
  const { t } = useTranslation();
  const { user, profile } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (user && profile) return <Navigate to="/" replace />;
  // Hesap açılınca katılma adımı e-posta doğrulamayı ve davet kodunu ister
  if (user) return <Navigate to="/katil" replace />;

  const clean = email.trim().toLowerCase();
  const problem = password ? passwordProblem(password, confirm || undefined) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!isEmail(clean)) { setError(t('errors.invalid_email')); return; }
    const p = passwordProblem(password, confirm);
    if (p) { setError(t(`auth.password.${p}`)); return; }
    setBusy(true); setError('');
    try {
      const { auth } = await firebase();
      const cred = await createUserWithEmailAndPassword(auth, clean, password);
      remember(keys.email, clean);
      await sendEmailVerification(cred.user, { url: `${location.origin}/katil` }).catch(() => {});
    } catch (err) {
      setError(t(authErrorKey(err)));
      setBusy(false);
    }
  }

  return (
    <section className="narrow stack">
      <h1>{t('signUp.title')}</h1>
      <p className="muted">{t('signUp.lead')}</p>
      <form onSubmit={submit} className="stack">
        <label>
          {t('auth.email')}
          <input type="email" autoComplete="email" inputMode="email" required value={email}
            placeholder={t('auth.emailHint')} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {email.includes('@') && isEmail(email) && !isSchoolEmail(email) && <p className="note">{t('auth.notSchool')}</p>}
        <label>
          {t('auth.password.new')}
          <input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label>
          {t('auth.password.confirm')}
          <input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </label>
        <p className={`small ${problem ? 'muted' : ''}`}>{problem ? t(`auth.password.${problem}`) : t('auth.password.rule')}</p>
        {error && (
          <p className="note error" role="alert">
            {error}{error === t('auth.errors.inUse') && <> <Link to="/giris">{t('nav.signIn')}</Link> · <Link to="/sifre-sifirla">{t('auth.forgot')}</Link></>}
          </p>
        )}
        <button className="btn" disabled={busy}>{busy ? t('signUp.creating') : t('signUp.submit')}</button>
      </form>
      <p className="small"><Link to="/giris">{t('signUp.haveAccount')}</Link></p>
    </section>
  );
}
