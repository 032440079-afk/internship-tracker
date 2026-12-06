#!/usr/bin/env node
/*
 * E-posta göndermeden giriş bağlantısı üretir (Spark planının günlük e-posta sınırı dolunca kurucunun kendisi için).
 * Bağlantı yalnızca terminale yazılır; tek kullanımlıktır, kimseyle paylaşma. Önce: npm --prefix worker run build
 *   FIREBASE_SERVICE_ACCOUNT="$(cat dosya.json)" node worker/scripts/signin-link.mjs <e-posta>
 * Bağlantıyı tarayıcıda aç; e-posta sorulursa aynı adresi yaz.
 */
import { accessToken } from '../lib/google/token.js';

const email = process.argv[2]?.trim().toLowerCase();
const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!email || !sa) { console.error('Kullanım: FIREBASE_SERVICE_ACCOUNT="$(cat dosya.json)" node worker/scripts/signin-link.mjs <e-posta>'); process.exit(1); }
const project = JSON.parse(sa).project_id;

const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${project}/accounts:sendOobCode`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${await accessToken(sa)}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    requestType: 'EMAIL_SIGNIN',
    email,
    continueUrl: `https://${project}.web.app/giris/dogrula`,
    canHandleCodeInApp: true,
    returnOobLink: true, // e-posta gönderilmez, bağlantı yanıtta döner
  }),
});
const j = await res.json();
if (!res.ok || !j.oobLink) { console.error('Bağlantı üretilemedi:', JSON.stringify(j)); process.exit(1); }
console.log('\nBu bağlantıyı Safari\'de aç (tek kullanımlık, paylaşma):\n\n' + j.oobLink + '\n');
