/*
 * Firebase bağlantısı. Ayarlar koda yazılmaz:
 *  - Yayında Firebase Hosting'in kendi verdiği /__/firebase/init.json okunur (eski site de böyle çalışıyordu).
 *  - Yerelde (npm run dev) gerçek projeye hiç dokunulmaz; "demo-intern" adlı sahte projeyle Emulator Suite'e bağlanılır.
 *    Böylece geliştirirken yanlışlıkla canlı veriye yazmak mümkün olmaz.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

export interface Services { app: FirebaseApp; auth: Auth; db: Firestore }

let ready: Promise<Services> | null = null;

export function firebase(): Promise<Services> {
  if (!ready) ready = init();
  return ready;
}

async function init(): Promise<Services> {
  const useEmulator = import.meta.env.DEV;
  const config = useEmulator
    ? { projectId: 'demo-intern', apiKey: 'demo-key', authDomain: 'demo-intern.firebaseapp.com' }
    : await fetch('/__/firebase/init.json').then((r) => {
        if (!r.ok) throw new Error(`Firebase ayarları alınamadı (${r.status})`);
        return r.json();
      });
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (useEmulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  return { app, auth, db };
}
