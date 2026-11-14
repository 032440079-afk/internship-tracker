import { NavLink, Link, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { setLang } from '../i18n';
import FeedbackButton from './FeedbackButton';

const NAV = [
  { to: '/ilanlar', key: 'jobs' },
  { to: '/basvurularim', key: 'board' },
  { to: '/belgelerim', key: 'documents' },
  { to: '/profil', key: 'profile' },
] as const;

export default function Layout() {
  const { t, i18n } = useTranslation();
  const other = i18n.language === 'tr' ? 'en' : 'tr';
  return (
    <div className="shell">
      <header className="top">
        <Link to="/" className="brand">{t('brand')}<span className="badge">{t('beta')}</span></Link>
        <nav className="nav" aria-label="main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}>{t(`nav.${n.key}`)}</NavLink>
          ))}
        </nav>
        <div className="actions">
          <button type="button" className="ghost" onClick={() => setLang(other)} title={t('lang.label')} lang={other}>
            {t('lang.switch')}
          </button>
          <NavLink to="/giris" className="btn">{t('nav.signIn')}</NavLink>
        </div>
      </header>
      <main className="main">
        <Outlet />
      </main>
      <footer className="foot">
        <span>© {new Date().getFullYear()} {t('brand')}</span>
        <Link to="/gizlilik">{t('footer.privacy')}</Link>
        <Link to="/kosullar">{t('footer.terms')}</Link>
      </footer>
      <FeedbackButton />
    </div>
  );
}
