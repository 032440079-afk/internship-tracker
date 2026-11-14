// Yalnızca emulator: bir admin hesabı ve bir deneme davet kodu açar. Gerçek projeye bağlanmayı reddeder.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node functions/scripts/seed-emulator.mjs
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Bu betik yalnızca emulator için.'); process.exit(1);
}
initializeApp({ projectId: 'demo-intern' });
const email = 'kurucu@ogr.uludag.edu.tr';
const u = await getAuth().getUserByEmail(email).catch(() => getAuth().createUser({ email, emailVerified: true }));
await getAuth().setCustomUserClaims(u.uid, { admin: true });
await getFirestore().doc('invites/DENEME26').set({
  ownerUid: null, createdBy: u.uid, usesLeft: 50, used: 0, allowNonSchool: false, disabled: false, note: 'emulator',
  expiresAt: null, createdAt: FieldValue.serverTimestamp(),
});
console.log(`admin: ${email} · davet kodu: DENEME26`);
