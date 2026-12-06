import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <section>
      <h1>{t('pages.notFound')}</h1>
      <Link to="/">{t('goHome')}</Link>
    </section>
  );
}
