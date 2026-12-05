import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import Layout from './components/Layout';
import RequireMember from './components/RequireMember';
import Home from './pages/Home';
import Legal from './pages/Legal';
import Placeholder from './pages/Placeholder';
import Jobs from './pages/Jobs';
import NotFound from './pages/NotFound';
import SignIn from './pages/SignIn';
import SignUp from './pages/SignUp';
import ResetPassword from './pages/ResetPassword';
import VerifyLink from './pages/VerifyLink';
import Join from './pages/Join';
import Welcome from './pages/Welcome';
import Profile from './pages/Profile';
import Admin from './pages/Admin';
import Assistant from './pages/Assistant';

// Sayfa adresleri Türkçe; Hosting tüm yolları index.html'e yönlendirir (firebase.json "rewrites").
const member = (el: ReactNode) => <RequireMember>{el}</RequireMember>;

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="/giris" element={<SignIn />} />
        <Route path="/giris/dogrula" element={<VerifyLink />} />
        <Route path="/kayit" element={<SignUp />} />
        <Route path="/sifre-sifirla" element={<ResetPassword />} />
        <Route path="/katil" element={<Join />} />
        <Route path="/hosgeldin" element={member(<Welcome />)} />
        <Route path="/profil" element={member(<Profile />)} />
        <Route path="/ilanlar" element={member(<Jobs />)} />
        <Route path="/basvurularim" element={member(<Placeholder page="board" />)} />
        <Route path="/belgelerim" element={member(<Placeholder page="documents" />)} />
        <Route path="/yonetim" element={<Admin />} />
        <Route path="/asistan" element={<Assistant />} />
        <Route path="/gizlilik" element={<Legal page="privacy" />} />
        <Route path="/kosullar" element={<Legal page="terms" />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
