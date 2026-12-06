import { useTranslation } from 'react-i18next';

/*
 * Gizlilik politikası ve kullanım koşulları. Metin yalnızca locales/*.json'da (legal.<sayfa>); bölümler dizi olarak
 * tutulur ki iki dilde aynı yapı kalsın. Metin özünden değişirse `updated` tarihi de değişir; açık rıza metni
 * (join.consent) değişirse ayrıca CONSENT_VERSION artırılır.
 */
interface Section { h: string; p: string[] }

export default function Legal({ page }: { page: 'privacy' | 'terms' }) {
  const { t } = useTranslation();
  const sections = t(`legal.${page}.sections`, { returnObjects: true }) as Section[];
  return (
    <article className="legal stack">
      <h1>{t(`pages.${page}`)}</h1>
      <p className="muted small">{t('legal.updated', { date: t(`legal.${page}.updated`) })}</p>
      <p>{t(`legal.${page}.intro`)}</p>
      {sections.map((s, i) => (
        <section key={i} className="stack">
          <h2>{i + 1}. {s.h}</h2>
          {s.p.map((p, j) => (p.startsWith('• ') ? <p key={j} className="legal-item">{p}</p> : <p key={j}>{p}</p>))}
        </section>
      ))}
    </article>
  );
}
