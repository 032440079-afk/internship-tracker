import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { call, errorKey } from '../api';
import { useAuth } from '../auth';

// Her sayfada duran geri bildirim butonu. Gönderilen metin hangi sayfadan geldiğiyle birlikte kaydedilir.
export default function FeedbackButton() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  const close = () => { setOpen(false); setState('idle'); setError(''); };
  async function send() {
    setState('sending'); setError('');
    try {
      await call('sendFeedback', { text, page: loc.pathname });
      setText(''); setState('sent');
    } catch (e) {
      setError(t(errorKey(e))); setState('idle');
    }
  }

  return (
    <>
      <button type="button" className="feedback-fab" onClick={() => setOpen(true)}>{t('feedback.button')}</button>
      {open && (
        <div className="dialog-backdrop" role="presentation" onClick={close}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="fb-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="fb-title">{t('feedback.title')}</h2>
            {!user ? (
              <p><Link to="/giris" onClick={close}>{t('feedbackSignIn')}</Link></p>
            ) : state === 'sent' ? (
              <p className="note ok" role="status">{t('feedbackSent')}</p>
            ) : (
              <>
                <textarea placeholder={t('feedback.placeholder')} rows={4} value={text} maxLength={4000}
                  onChange={(e) => setText(e.target.value)} autoFocus />
                {error && <p className="note error" role="alert">{error}</p>}
              </>
            )}
            <div className="row">
              <button type="button" className="ghost" onClick={close}>{t('feedback.close')}</button>
              {user && state !== 'sent' && (
                <button type="button" className="btn" disabled={state === 'sending' || text.trim().length < 3} onClick={send}>
                  {t('feedback.send')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
