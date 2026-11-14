import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

export default function Home() {
  const { t } = useTranslation();
  const points = t('home.points', { returnObjects: true }) as string[];
  return (
    <section className="hero">
      <h1>{t('home.title')}</h1>
      <p className="lead">{t('home.lead')}</p>
      <ul className="points">
        {points.map((p) => <li key={p}>{p}</li>)}
      </ul>
      <p className="muted">{t('home.access')}</p>
      <Link to="/giris" className="btn big">{t('home.cta')}</Link>
    </section>
  );
}
