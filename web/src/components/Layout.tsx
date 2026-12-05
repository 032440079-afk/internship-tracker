import { useEffect } from 'react';
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { setLang } from '../i18n';
import { useAuth } from '../auth';
import { call } from '../api';
import FeedbackButton from './FeedbackButton';

const NAV = [
  { to: '/ilanlar', key: 'jobs' },
  { to: '/basvurularim', key: 'board' },
  { to: '/belgelerim', key: 'documents' },
  { to: '/profil', key: 'profile' },
] as const;

export default function Layout() {
  const { t, i18n } = useTranslation();
  const { user, profile, isAdmin, signOut } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const other = i18n.language === 'tr' ? 'en' : 'tr';

  // Üyelerin sayfa gezintisi (çerezsiz, ürün içi): canlıya geçiş kararı için hangi bölümlerin kullanıldığı.
  // Bağımlılık belge değil "üye mi" bilgisi: kredi değişince belge yenilenir ama sayfa görüntülenmiş sayılmamalı.
  const isMember = !!profile;
  useEffect(() => {
    if (isMember) void call('track', { name: 'page_view', props: { path: loc.pathname } }).catch(() => {});
  }, [loc.pathname, isMember]);

  return (
    <div className="shell">
      {/* Eskiden menü başlığın içindeydi; artık canlıdaki Staj Panosu gibi: başlık satırı, altında bağlantılar */}
      <header className="site-head">
        <Link to="/" className="brand">🎯 {t('brand')}<span className="badge">{t('beta')}</span></Link>
        <div className="actions">
          {user?.email && <span className="who">{user.email}</span>}
          <button type="button" className="ghost" onClick={() => setLang(other)} title={t('lang.label')} lang={other}>
            {t('lang.switch')}
          </button>
          {user ? (
            <button type="button" className="ghost" onClick={async () => { await signOut(); nav('/', { replace: true }); }}>{t('nav.signOut')}</button>
          ) : (
            <>
              <NavLink to="/kayit" className="ghost">{t('nav.signUp')}</NavLink>
              <NavLink to="/giris" className="btn">{t('nav.signIn')}</NavLink>
            </>
          )}
        </div>
      </header>
      {profile && (
        <nav className="nav" aria-label="main">
          {NAV.map((n) => <NavLink key={n.to} to={n.to}>{t(`nav.${n.key}`)}</NavLink>)}
          {isAdmin && <NavLink to="/asistan">{t('nav.assistant')}</NavLink>}
          {isAdmin && <NavLink to="/yonetim">{t('nav.admin')}</NavLink>}
        </nav>
      )}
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
