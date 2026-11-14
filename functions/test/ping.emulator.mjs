// Emulator'da uçtan uca deneme: sahte kullanıcı aç, ping'i girişsiz ve girişli çağır.
// Çalıştır (kökten): firebase emulators:exec --project demo-intern --only auth,functions "node functions/test/ping.emulator.mjs"
import assert from 'node:assert/strict';

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const FN = 'http://127.0.0.1:5001/demo-intern/europe-west1/ping';

const call = (token) => fetch(FN, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify({ data: {} }),
});

const anon = await call();
assert.equal(anon.status, 401, 'girişsiz çağrı reddedilmeli');

const signUp = await fetch(`${AUTH}/accounts:signUp?key=demo-key`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'deneme@ogr.uludag.edu.tr', password: 'deneme-123456', returnSecureToken: true }),
}).then((r) => r.json());
assert.ok(signUp.idToken, 'emulator kullanıcısı açılmalı');

const ok = await call(signUp.idToken).then((r) => r.json());
assert.equal(ok.result.ok, true);
assert.equal(ok.result.uid, signUp.localId);
assert.equal(ok.result.region, 'europe-west1');
console.log('ping emulator testi geçti');
