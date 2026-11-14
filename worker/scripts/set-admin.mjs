// İlk admin'i atar. Kurucu kendi bilgisayarında bir kez çalıştırır (önce: npm --prefix worker run build):
//   FIREBASE_SERVICE_ACCOUNT="$(cat /yol/servis-hesabi.json)" node worker/scripts/set-admin.mjs <uid>
// uid: Firebase Console → Authentication → Users'ta kullanıcının "User UID" değeri (önce sitede bir kez giriş yap).
// Servis hesabı dosyası repoya konmaz (.gitignore: *-adminsdk-*.json).
import { AuthAdmin } from '../lib/google/auth.js';

const uid = process.argv[2];
const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!uid || !sa) { console.error('Kullanım: FIREBASE_SERVICE_ACCOUNT="$(cat dosya.json)" node worker/scripts/set-admin.mjs <uid>'); process.exit(1); }
const auth = new AuthAdmin({ FIREBASE_PROJECT_ID: JSON.parse(sa).project_id, FIREBASE_SERVICE_ACCOUNT: sa, ALLOWED_ORIGINS: '' });
const user = await auth.getUser(uid);
if (!user) { console.error('Bu uid ile bir hesap yok.'); process.exit(1); }
await auth.setCustomUserClaims(uid, { ...user.customClaims, admin: true });
console.log(`${user.email} artık admin. Sitede çıkış yapıp yeniden gir.`);
