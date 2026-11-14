/*
 * Firebase bağlantısı. Ayarlar koda yazılmaz:
 *  - Yayında Firebase Hosting'in kendi verdiği /__/firebase/init.json okunur (eski site de böyle çalışıyordu).
 *  - Yerelde (npm run dev) gerçek projeye hiç dokunulmaz; "demo-intern" adlı sahte projeyle Emulator Suite'e bağlanılır.
 *    Böylece geliştirirken yanlışlıkla canlı veriye yazmak mümkün olmaz.
 */
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';

export const REGION = 'europe-west1';

export interface Services { app: FirebaseApp; auth: Auth; db: Firestore; functions: Functions }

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
  const functions = getFunctions(app, REGION);
  if (useEmulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
  return { app, auth, db, functions };
}
