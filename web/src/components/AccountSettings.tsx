import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EmailAuthProvider, linkWithCredential, reauthenticateWithCredential, sendPasswordResetEmail, updatePassword } from 'firebase/auth';
import { firebase } from '../firebase';
import { useAuth } from '../auth';
import { authErrorKey, passwordProblem } from '../pages/SignIn';

/*
 * Profildeki hesap bölümü: e-posta ve doğrulama durumu, şifre değiştirme (şifresi olan) ya da şifre belirleme
 * (eskiden yalnızca bağlantıyla giren üye), sıfırlama bağlantısı ve çıkış.
 */
export default function AccountSettings() {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!user?.email) return null;

  const hasPassword = user.providerData.some((p) => p.providerId === 'password');

  async function save(e: FormEvent) {
    e.preventDefault();
    const p = passwordProblem(next, confirm);
    if (p) { setMsg({ ok: false, text: t(`auth.password.${p}`) }); return; }
    setBusy(true); setMsg(null);
    try {
      if (hasPassword) {
        // Şifre değişikliği yakın zamanda kimlik doğrulama ister: mevcut şifreyle yeniden doğrula
        await reauthenticateWithCredential(user!, EmailAuthProvider.credential(user!.email!, current));
        await updatePassword(user!, next);
      } else {
        await linkWithCredential(user!, EmailAuthProvider.credential(user!.email!, next));
      }
      setCurrent(''); setNext(''); setConfirm('');
      setMsg({ ok: true, text: t(hasPassword ? 'account.changed' : 'account.set') });
    } catch (err) {
      setMsg({ ok: false, text: t(authErrorKey(err)) });
    } finally {
      setBusy(false);
    }
  }

  async function sendReset() {
    try {
      const { auth } = await firebase();
      await sendPasswordResetEmail(auth, user!.email!, { url: `${location.origin}/giris` });
      setMsg({ ok: true, text: t('reset.sent', { email: user!.email }) });
    } catch (err) { setMsg({ ok: false, text: t(authErrorKey(err)) }); }
  }

  return (
    <div>
      <h2>{t('account.title')}</h2>
      <div className="card stack">
        <div className="row between">
          <span>{user.email}</span>
          <span className={`badge ${user.emailVerified ? 'b-hi' : 'b-mid'}`}>{t(user.emailVerified ? 'account.verified' : 'account.unverified')}</span>
        </div>
        <form className="stack" onSubmit={save}>
          <strong>{t(hasPassword ? 'account.change' : 'account.setTitle')}</strong>
          {!hasPassword && <p className="muted small">{t('account.setHint')}</p>}
          {hasPassword && (
            <label>{t('auth.password.current')}
              <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
            </label>
          )}
          <label>{t('auth.password.new')}
            <input type="password" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
          <label>{t('auth.password.confirm')}
            <input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
          <p className="muted small">{t('auth.password.rule')}</p>
          {msg && <p className={`note ${msg.ok ? 'ok' : 'error'}`} role="status">{msg.text}</p>}
          <div className="row between">
            <button className="btn" disabled={busy}>{t(hasPassword ? 'account.changeBtn' : 'account.setBtn')}</button>
            <button type="button" className="ghost small" onClick={() => void sendReset()}>{t('account.sendReset')}</button>
          </div>
        </form>
        <button type="button" className="ghost" onClick={async () => { await signOut(); nav('/', { replace: true }); }}>{t('account.signOut')}</button>
      </div>
    </div>
  );
}
