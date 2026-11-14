// Yalnızca emulator: bir admin hesabı ve bir deneme davet kodu açar. Kökten: node worker/scripts/seed-emulator.mjs
import { db, user } from '../test/harness.mjs';

const email = 'kurucu@ogr.uludag.edu.tr';
const u = await user(email, { admin: true }).catch(() => null);
await db.batch().set('invites/DENEME26', {
  ownerUid: null, createdBy: u?.uid ?? null, usesLeft: 50, used: 0, allowNonSchool: false, disabled: false, note: 'emulator',
  expiresAt: null, createdAt: new Date(),
}).commit();
console.log(`admin: ${email} · davet kodu: DENEME26`);
