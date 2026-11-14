import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { sendSignInLinkToEmail } from 'firebase/auth';
import { firebase } from '../firebase';
import { useAuth } from '../auth';
import { keys, remember } from '../storage';

const SCHOOL_DOMAINS = ['ogr.uludag.edu.tr'];
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export const isSchoolEmail = (s: string) => SCHOOL_DOMAINS.includes(s.trim().toLowerCase().split('@')[1] ?? '');

export default function SignIn() {
  const { t } = useTranslation();
  const { user, profile } = useAuth();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');

  if (user && profile) return <Navigate to="/" replace />;
  if (user && profile === null) return <Navigate to="/katil" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!isEmail(clean)) { setError(t('errors.invalid_email')); return; }
    setState('sending'); setError('');
    try {
      const { auth } = await firebase();
      await sendSignInLinkToEmail(auth, clean, { url: `${location.origin}/giris/dogrula`, handleCodeInApp: true });
      remember(keys.email, clean);
      setState('sent');
    } catch {
      setState('error'); setError(t('errors.generic'));
    }
  }

  return (
    <section className="narrow">
      <h1>{t('auth.title')}</h1>
      <p className="muted">{t('auth.lead')}</p>
      {state === 'sent' ? (
        <p className="note ok" role="status">{t('auth.sent', { email: email.trim().toLowerCase() })}</p>
      ) : (
        <form onSubmit={submit} className="stack">
          <label>
            {t('auth.email')}
            <input type="email" autoComplete="email" inputMode="email" required value={email}
              placeholder={t('auth.emailHint')} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {email.includes('@') && isEmail(email) && !isSchoolEmail(email) && <p className="note">{t('auth.notSchool')}</p>}
          {error && <p className="note error" role="alert">{error}</p>}
          <button className="btn" disabled={state === 'sending'}>{state === 'sending' ? t('auth.sending') : t('auth.send')}</button>
        </form>
      )}
    </section>
  );
}
