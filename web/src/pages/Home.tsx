import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';

export default function Home() {
  const { t } = useTranslation();
  const points = t('home.points', { returnObjects: true }) as string[];
  // Solda manşet ve katılma düğmesi, sağda kısa özellik listesi (dar ekranda alt alta)
  return (
    <section className="hero">
      <div>
        <h1>{t('home.title')}</h1>
        <p className="lead">{t('home.lead')}</p>
        <div className="hero-cta">
          <Link to="/katil" className="btn big">{t('home.cta')}</Link>
          <p className="muted">{t('home.access')}</p>
        </div>
      </div>
      <ul className="points">
        {points.map((p) => <li key={p}>{p}</li>)}
      </ul>
    </section>
  );
}
