import { useState } from 'react';
import { useTranslation } from 'react-i18next';

// Her sayfada duran geri bildirim butonu. Gönderme (Firestore feedback koleksiyonu) Faz 1'de bağlanacak;
// o zamana kadar form kapalı ve bunu açıkça söylüyor.
export default function FeedbackButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="feedback-fab" onClick={() => setOpen(true)}>{t('feedback.button')}</button>
      {open && (
        <div className="dialog-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="fb-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="fb-title">{t('feedback.title')}</h2>
            <textarea placeholder={t('feedback.placeholder')} rows={4} disabled />
            <p className="muted">{t('feedback.soon')}</p>
            <div className="row">
              <button type="button" className="ghost" onClick={() => setOpen(false)}>{t('feedback.close')}</button>
              <button type="button" className="btn" disabled>{t('feedback.send')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
