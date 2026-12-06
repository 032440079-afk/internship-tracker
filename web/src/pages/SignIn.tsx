import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { sendSignInLinkToEmail, signInWithEmailAndPassword } from 'firebase/auth';
import { firebase } from '../firebase';
import { useAuth } from '../auth';
import { keys, recall, remember } from '../storage';

const SCHOOL_DOMAINS = ['ogr.uludag.edu.tr'];
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export const isSchoolEmail = (s: string) => SCHOOL_DOMAINS.includes(s.trim().toLowerCase().split('@')[1] ?? '');

/** Şifre kuralı (üye olma, değiştirme, sıfırlama aynı kuralı kullanır). null = uygun. */
export function passwordProblem(p: string, confirm?: string): 'short' | 'weak' | 'mismatch' | null {
  if (p.length < 8) return 'short';
  if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(p) || !/\d/.test(p)) return 'weak';
  if (confirm !== undefined && p !== confirm) return 'mismatch';
  return null;
}

/** Firebase Auth hata kodundan arayüz anahtarı. Hesabın var olup olmadığı sızmasın diye giriş hataları tek mesaj. */
export function authErrorKey(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials'].includes(code)) return 'auth.errors.badLogin';
  if (code === 'auth/too-many-requests') return 'auth.errors.tooMany';
  if (code === 'auth/user-disabled') return 'auth.errors.disabled';
  if (code === 'auth/email-already-in-use') return 'auth.errors.inUse';
  if (code === 'auth/weak-password') return 'auth.password.weak';
  if (code === 'auth/requires-recent-login') return 'auth.errors.recent';
  if (code === 'auth/invalid-email') return 'errors.invalid_email';
  if (code === 'auth/network-request-failed') return 'auth.errors.network';
  return 'errors.generic';
}

/*
 * Giriş. Eskiden yalnızca e-posta bağlantısıyla (şifresiz) giriliyordu; artık varsayılan e-posta + şifre,
 * bağlantıyla giriş ikinci seçenek olarak duruyor (şifresini hiç belirlememiş eski üyeler için).
 */
export default function SignIn() {
  const { t } = useTranslation();
  const { user, profile } = useAuth();
  const [mode, setMode] = useState<'password' | 'link'>('password');
  const [email, setEmail] = useState(() => recall(keys.email) ?? '');
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState('');

  if (user && profile) return <Navigate to="/" replace />;
  if (user && profile === null) return <Navigate to="/katil" replace />;

  const clean = email.trim().toLowerCase();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!isEmail(clean)) { setError(t('errors.invalid_email')); return; }
    setState('busy'); setError('');
    try {
      const { auth } = await firebase();
      remember(keys.email, clean);
      if (mode === 'password') {
        await signInWithEmailAndPassword(auth, clean, password);
        setState('idle'); // yönlendirmeyi oturum durumu yapar (yukarıdaki Navigate)
      } else {
        await sendSignInLinkToEmail(auth, clean, { url: `${location.origin}/giris/dogrula`, handleCodeInApp: true });
        setState('sent');
      }
    } catch (err) {
      setState('idle'); setError(t(authErrorKey(err)));
    }
  }

  return (
    <section className="narrow stack">
      <h1>{t('auth.title')}</h1>
      <div className="tabs" role="tablist">
        {(['password', 'link'] as const).map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'tab on' : 'tab'}
            onClick={() => { setMode(m); setError(''); setState('idle'); }}>{t(`auth.mode.${m}`)}</button>
        ))}
      </div>
      <p className="muted">{t(mode === 'password' ? 'auth.leadPassword' : 'auth.lead')}</p>
      {state === 'sent' ? (
        <p className="note ok" role="status">{t('auth.sent', { email: clean })}</p>
      ) : (
        <form onSubmit={submit} className="stack">
          <label>
            {t('auth.email')}
            <input type="email" autoComplete="email" inputMode="email" required value={email}
              placeholder={t('auth.emailHint')} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {mode === 'password' && (
            <label>
              {t('auth.password.label')}
              <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          )}
          {mode === 'link' && email.includes('@') && isEmail(email) && !isSchoolEmail(email) && <p className="note">{t('auth.notSchool')}</p>}
          {error && <p className="note error" role="alert">{error}</p>}
          <button className="btn" disabled={state === 'busy'}>
            {state === 'busy' ? t('auth.sending') : t(mode === 'password' ? 'auth.signIn' : 'auth.send')}
          </button>
        </form>
      )}
      <p className="row between small">
        <Link to="/kayit">{t('auth.noAccount')}</Link>
        <Link to="/sifre-sifirla">{t('auth.forgot')}</Link>
      </p>
    </section>
  );
}
