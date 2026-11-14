import { useTranslation } from 'react-i18next';

export default function Placeholder({ page, legal = false }: { page: string; legal?: boolean }) {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t(`pages.${page}`)}</h1>
      <p className="muted">{legal ? t('legalPlaceholder') : t('soon')}</p>
    </section>
  );
}
