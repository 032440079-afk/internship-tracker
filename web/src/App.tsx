import { Route, Routes } from 'react-router';
import Layout from './components/Layout';
import Home from './pages/Home';
import Placeholder from './pages/Placeholder';
import NotFound from './pages/NotFound';

// Sayfa adresleri Türkçe; Hosting tüm yolları index.html'e yönlendirir (firebase.json "rewrites").
export const ROUTES = [
  { path: '/ilanlar', page: 'jobs' },
  { path: '/basvurularim', page: 'board' },
  { path: '/belgelerim', page: 'documents' },
  { path: '/profil', page: 'profile' },
  { path: '/yonetim', page: 'admin' },
  { path: '/giris', page: 'signIn' },
  { path: '/gizlilik', page: 'privacy', legal: true },
  { path: '/kosullar', page: 'terms', legal: true },
] as const;

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        {ROUTES.map((r) => (
          <Route key={r.path} path={r.path} element={<Placeholder page={r.page} legal={'legal' in r && r.legal} />} />
        ))}
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
