import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { sendPasswordResetEmail } from 'firebase/auth';
import { firebase } from '../firebase';
import { useAuth } from '../auth';
import { keys, recall } from '../storage';
import { authErrorKey, isEmail } from './SignIn';

/*
 * Şifremi unuttum: Firebase şifre sıfırlama e-postası gönderir; yeni şifre Firebase'in kendi sayfasında belirlenir,
 * sonra giriş sayfasına dönülür. Bağlantıyla giren (şifresi olmayan) üye de bu yolla şifre belirleyebilir.
 * Adresin kayıtlı olup olmadığı söylenmez (hesap avcılığına karşı): her durumda aynı mesaj.
 */
export default function ResetPassword() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [email, setEmail] = useState(() => user?.email ?? recall(keys.email) ?? '');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState('');
  const clean = email.trim().toLowerCase();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!isEmail(clean)) { setError(t('errors.invalid_email')); return; }
    setState('busy'); setError('');
    try {
      const { auth } = await firebase();
      await sendPasswordResetEmail(auth, clean, { url: `${location.origin}/giris` });
      setState('sent');
    } catch (err) {
      const key = authErrorKey(err);
      // Kayıtsız adres de "gönderildi" görünür
      if (key === 'auth.errors.badLogin') { setState('sent'); return; }
      setState('idle'); setError(t(key));
    }
  }

  return (
    <section className="narrow stack">
      <h1>{t('reset.title')}</h1>
      <p className="muted">{t('reset.lead')}</p>
      {state === 'sent' ? (
        <p className="note ok" role="status">{t('reset.sent', { email: clean })}</p>
      ) : (
        <form onSubmit={submit} className="stack">
          <label>
            {t('auth.email')}
            <input type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {error && <p className="note error" role="alert">{error}</p>}
          <button className="btn" disabled={state === 'busy'}>{state === 'busy' ? t('auth.sending') : t('reset.submit')}</button>
        </form>
      )}
      <p className="small"><Link to="/giris">{t('reset.back')}</Link></p>
    </section>
  );
}
