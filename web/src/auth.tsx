/*
 * Oturum ve kullanıcı belgesi. `profile` undefined = yükleniyor, null = giriş yapmış ama üye değil.
 * Kullanıcı belgesi canlı dinlenir: kredi, askı ya da bölüm değişince ekran kendiliğinden güncellenir.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { firebase } from './firebase';
import { call } from './api';

export interface Student {
  studentNo: string; unit: string | null; unitCode: string; department: string | null; deptCode: string;
  entryYear: number; classYear: number; source: 'number' | 'user' | 'unknown'; confirmed: boolean;
}
export interface Profile {
  email: string; schoolId: string | null; student: Student | null;
  credits: { jobs: number; coverLetters: number; ats: number };
  myInviteCode: string; referral: { successful: number };
  abuse: { banned: boolean; suspendedUntil: number | null };
}
interface AuthState { user: User | null | undefined; profile: Profile | null | undefined; isAdmin: boolean; signOut: () => Promise<void> }

const Ctx = createContext<AuthState>({ user: undefined, profile: undefined, isAdmin: false, signOut: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [isAdmin, setAdmin] = useState(false);

  useEffect(() => {
    let unsubDoc = () => {};
    let unsubAuth = () => {};
    firebase().then(({ auth, db }) => {
      // onIdTokenChanged: claim değişince (admin atanınca, join sonrası) de tetiklenir; onAuthStateChanged tetiklenmezdi.
      let currentUid: string | null = null;
      unsubAuth = onIdTokenChanged(auth, async (u) => {
        setUser(u);
        const claims = u ? (await u.getIdTokenResult()).claims : {};
        setAdmin(claims.admin === true);
        if (!u) { unsubDoc(); currentUid = null; setProfile(null); return; }
        if (u.uid === currentUid) return;
        unsubDoc();
        currentUid = u.uid;
        setProfile(undefined);
        let repaired = false;
        unsubDoc = onSnapshot(doc(db, 'users', u.uid),
          (s) => {
            const p = s.exists() ? (s.data() as Profile) : null;
            setProfile(p);
            // Üye belgesi var ama claim yoksa (join yarıda kaldıysa) sunucu tamamlar.
            if (p && !p.abuse?.banned && claims.member !== true && !repaired) {
              repaired = true;
              void call('join', {}).then(() => u.getIdToken(true)).catch(() => {});
            }
          },
          () => setProfile(null));
      });
    }).catch(() => { setUser(null); setProfile(null); });
    return () => { unsubAuth(); unsubDoc(); };
  }, []);

  const doSignOut = async () => { const { auth } = await firebase(); await signOut(auth); };
  return <Ctx.Provider value={{ user, profile, isAdmin, signOut: doSignOut }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

/** join sonrası sunucunun verdiği `member` claim'ini almak için token'ı yeniler. */
export async function refreshToken() {
  const { auth } = await firebase();
  await auth.currentUser?.getIdToken(true);
}
