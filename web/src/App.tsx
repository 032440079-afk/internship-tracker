import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import Layout from './components/Layout';
import RequireMember from './components/RequireMember';
import Home from './pages/Home';
import Placeholder from './pages/Placeholder';
import NotFound from './pages/NotFound';
import SignIn from './pages/SignIn';
import VerifyLink from './pages/VerifyLink';
import Join from './pages/Join';
import Welcome from './pages/Welcome';
import Profile from './pages/Profile';
import Admin from './pages/Admin';

// Sayfa adresleri Türkçe; Hosting tüm yolları index.html'e yönlendirir (firebase.json "rewrites").
const member = (el: ReactNode) => <RequireMember>{el}</RequireMember>;

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="/giris" element={<SignIn />} />
        <Route path="/giris/dogrula" element={<VerifyLink />} />
        <Route path="/katil" element={<Join />} />
        <Route path="/hosgeldin" element={member(<Welcome />)} />
        <Route path="/profil" element={member(<Profile />)} />
        <Route path="/ilanlar" element={member(<Placeholder page="jobs" />)} />
        <Route path="/basvurularim" element={member(<Placeholder page="board" />)} />
        <Route path="/belgelerim" element={member(<Placeholder page="documents" />)} />
        <Route path="/yonetim" element={<Admin />} />
        <Route path="/gizlilik" element={<Placeholder page="privacy" legal />} />
        <Route path="/kosullar" element={<Placeholder page="terms" legal />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
