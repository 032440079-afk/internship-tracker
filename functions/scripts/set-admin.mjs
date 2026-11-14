// İlk admin'i atar. Kurucu kendi bilgisayarında, servis hesabıyla bir kez çalıştırır:
//   GOOGLE_APPLICATION_CREDENTIALS=/yol/servis-hesabi.json node functions/scripts/set-admin.mjs eposta@ogr.uludag.edu.tr
// Servis hesabı dosyası repoya konmaz (.gitignore: *-adminsdk-*.json).
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const email = process.argv[2];
if (!email) { console.error('Kullanım: node functions/scripts/set-admin.mjs <e-posta>'); process.exit(1); }
initializeApp({ credential: applicationDefault() });
const auth = getAuth();
const user = await auth.getUserByEmail(email).catch(() => null);
if (!user) { console.error('Bu e-postayla bir hesap yok. Önce sitede bir kez giriş yap.'); process.exit(1); }
await auth.setCustomUserClaims(user.uid, { ...(user.customClaims ?? {}), admin: true });
console.log(`${email} artık admin. Sitede çıkış yapıp yeniden gir.`);
