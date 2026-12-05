import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { isSignInWithEmailLink, signInWithEmailLink } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { firebase } from '../firebase';
import { forget, keys, recall } from '../storage';

// E-postadaki bağlantı buraya gelir. Bağlantı başka cihazda açılırsa e-posta yeniden sorulur
// (Firebase'in önerdiği koruma: bağlantıyı ele geçiren biri adresi bilmeden giriş yapamasın).
export default function VerifyLink() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [needEmail, setNeedEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [bad, setBad] = useState(false);
  // Hata kodu ekranda küçük yazılır: kullanıcı geri bildirimde iletebilsin (ör. auth/invalid-action-code).
  const [code, setCode] = useState('');

  async function finish(addr: string) {
    try {
      const { auth, db } = await firebase();
      const cred = await signInWithEmailLink(auth, addr, location.href);
      forget(keys.email);
      const member = (await getDoc(doc(db, 'users', cred.user.uid))).exists();
      nav(member ? '/' : '/katil', { replace: true });
    } catch (e) {
      console.error('signInWithEmailLink', e);
      setCode((e as { code?: string }).code ?? String(e));
      setBad(true);
    }
  }

  useEffect(() => {
    firebase().then(({ auth }) => {
      if (!isSignInWithEmailLink(auth, location.href)) { setCode('not-a-sign-in-link'); setBad(true); return; }
      const stored = recall(keys.email);
      if (stored) void finish(stored); else setNeedEmail(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (bad) return <section className="narrow"><p className="note error">{t('auth.badLink')}{code && <><br /><span className="small muted">{code}</span></>}</p><Link to="/giris" className="btn">{t('auth.again')}</Link></section>;
  if (!needEmail) return <p className="muted">{t('auth.verifying')}</p>;
  return (
    <section className="narrow">
      <form className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); void finish(email.trim().toLowerCase()); }}>
        <label>{t('auth.confirmEmail')}<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button className="btn">{t('auth.continue')}</button>
      </form>
    </section>
  );
}
