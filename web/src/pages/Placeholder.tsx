import { useTranslation } from 'react-i18next';

// Henüz yapılmamış sayfalar. Eskiden yasal metinler de buradaydı, artık pages/Legal.tsx'te.
export default function Placeholder({ page }: { page: string }) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t(`pages.${page}`)}</h1>
      <p className="muted">{t('soon')}</p>
    </section>
  );
}
