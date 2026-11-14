import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth';

// Üyelere özel sayfalar: giriş yoksa girişe, üyelik yoksa katılma sayfasına; askı/yasakta nedenini gösterir.
export default function RequireMember({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const { t, i18n } = useTranslation();
  const loc = useLocation();
  if (user === undefined || (user && profile === undefined)) return <p className="muted">{t('loading')}</p>;
  if (!user) return <Navigate to="/giris" replace state={{ from: loc.pathname }} />;
  if (!profile) return <Navigate to="/katil" replace />;
  if (profile.abuse?.banned) return <p className="note error">{t('blocked.banned')}</p>;
  const until = profile.abuse?.suspendedUntil;
  if (until && until > Date.now()) {
    return <p className="note error">{t('blocked.suspended', { until: new Date(until).toLocaleString(i18n.language) })}</p>;
  }
  return <>{children}</>;
}
