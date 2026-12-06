import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../api';
import { sendEmailVerification } from 'firebase/auth';
import { refreshToken, useAuth } from '../auth';
import { forget, keys, recall, remember } from '../storage';

// Sunucudaki CONSENT_VERSION ile aynı olmalı; metin değişirse ikisi birlikte değişir.
export const CONSENT_VERSION = '2026-11-26';

export default function Join() {
  const { t } = useTranslation();
  const { user, profile } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [code, setCode] = useState(() => params.get('kod') ?? recall(keys.invite) ?? '');
  const [valid, setValid] = useState<boolean | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [joined, setJoined] = useState(false);
  const [verifyNote, setVerifyNote] = useState('');
  const [, setTick] = useState(0);

  useEffect(() => {
    const fromLink = params.get('kod');
    if (fromLink) remember(keys.invite, fromLink);
  }, [params]);

  useEffect(() => {
    const c = code.trim();
    if (c.length < 6) { setValid(null); return; }
    const id = setTimeout(() => {
      call<{ valid: boolean }>('checkInvite', { code: c }).then((r) => setValid(r.valid)).catch(() => setValid(null));
    }, 400);
    return () => clearTimeout(id);
  }, [code]);

  // Katılır katılmaz kullanıcı belgesi gelir; o anda ana sayfaya değil hoş geldin ekranına gidilmeli.
  if (joined) return <Navigate to="/hosgeldin" replace />;
  if (user && profile) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!consent) { setError(t('errors.consent_required')); return; }
    setBusy(true); setError('');
    try {
      setJoined(true);
      await call('join', { code: code.trim(), consent: CONSENT_VERSION });
      forget(keys.invite);
      await refreshToken();
      nav('/hosgeldin', { replace: true });
    } catch (err) {
      setJoined(false);
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow">
      <h1>{t('join.title')}</h1>
      <p className="muted">{t('join.lead')}</p>
      <form className="stack" onSubmit={submit}>
        <label>
          {t('join.code')}
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters"
            autoComplete="off" spellCheck={false} maxLength={14} />
        </label>
        {valid === true && <p className="note ok">{t('join.codeValid')}</p>}
        {valid === false && <p className="note error">{t('join.codeInvalid')}</p>}
        {user && !user.emailVerified ? (
          <div className="card stack">
            <strong>{t('join.verifyTitle')}</strong>
            <p className="muted">{t('join.verifyLead', { email: user.email })}</p>
            {verifyNote && <p className="note" role="status">{verifyNote}</p>}
            <div className="row between">
              <button type="button" className="btn" onClick={async () => {
                // Bağlantıya başka sekmede tıklandıysa: kullanıcıyı ve token'ı yenile (email_verified claim'i gelsin)
                await user.reload(); await refreshToken(); setTick((n) => n + 1);
                if (!user.emailVerified) setVerifyNote(t('join.notYet'));
              }}>{t('join.verified')}</button>
              <button type="button" className="ghost small" onClick={async () => {
                try { await sendEmailVerification(user, { url: `${location.origin}/katil` }); setVerifyNote(t('join.resent')); }
                catch { setVerifyNote(t('auth.errors.tooMany')); }
              }}>{t('join.resend')}</button>
            </div>
          </div>
        ) : user ? (
          <>
            <fieldset className="consent">
              <legend>{t('join.consentLabel')}</legend>
              <label className="check">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
                <span>{t('join.consent')}</span>
              </label>
              <Link to="/gizlilik" target="_blank">{t('join.readPrivacy')}</Link>
            </fieldset>
            {error && <p className="note error" role="alert">{error}</p>}
            <button className="btn" disabled={busy || !consent}>{busy ? t('join.joining') : t('join.submit')}</button>
          </>
        ) : (
          <div className="row between">
            <Link to="/kayit" className="btn" onClick={() => remember(keys.invite, code.trim())}>{t('join.signUpFirst')}</Link>
            <Link to="/giris" className="ghost" onClick={() => remember(keys.invite, code.trim())}>{t('join.signInFirst')}</Link>
          </div>
        )}
      </form>
    </section>
  );
}
