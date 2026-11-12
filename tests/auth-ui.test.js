// Çalıştır: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { messageFor, validEmail, passwordIssues, passwordStrength, needsVerification } = require('../docs/auth-ui.js');

test('hata kodları Türkçe mesaja çevrilir; hesap var/yok sızdırılmaz', () => {
  assert.strictEqual(messageFor('auth/user-not-found'), messageFor('auth/wrong-password'));
  assert.strictEqual(messageFor('auth/invalid-credential'), 'E-posta ya da şifre hatalı.');
  assert.match(messageFor('auth/operation-not-allowed'), /E-posta\/Şifre/);
  assert.strictEqual(messageFor('auth/popup-closed-by-user'), '');   // kullanıcı kendi kapattı, hata gösterme
  assert.match(messageFor('auth/bilinmeyen-kod'), /auth\/bilinmeyen-kod/);
  assert.ok(messageFor(undefined).length > 0);
  assert.ok(messageFor('constructor').includes('Bir hata oluştu')); // prototip anahtarları mesaj sayılmaz
});

test('e-posta doğrulama', () => {
  for (const ok of ['a@b.co', 'ad.soyad+x@example.com', ' a@b.com ']) assert.ok(validEmail(ok), ok);
  for (const bad of ['', 'a', 'a@b', 'a@@b.com', 'a b@c.com', null]) assert.ok(!validEmail(bad), String(bad));
});

test('şifre kuralları', () => {
  assert.deepStrictEqual(passwordIssues('Mavideniz42'), []);
  assert.ok(passwordIssues('abc').includes('En az 8 karakter'));
  assert.ok(passwordIssues('12345678').includes('En az bir harf'));
  assert.ok(passwordIssues('abcdefgh').includes('En az bir rakam'));
  assert.ok(passwordIssues('password1').includes('Çok yaygın bir şifre'));
  assert.ok(passwordIssues('Abc12345').includes('Çok yaygın bir şifre'));
  assert.ok(passwordIssues('şifreşifre1').length === 0, 'Türkçe harfler harf sayılır');
});

test('şifre gücü 0–4 aralığında ve uzun/karışık şifre daha güçlü', () => {
  assert.strictEqual(passwordStrength(''), 0);
  assert.strictEqual(passwordStrength('abc'), 1);
  const a = passwordStrength('Mavideniz42'), b = passwordStrength('Mavideniz42xyz!');
  assert.ok(a >= 2 && b > a && b <= 4);
});

test('doğrulama gerekir mi: yalnızca şifreyle kaydolup doğrulamayanlar', () => {
  assert.ok(needsVerification({ emailVerified: false, providerData: [{ providerId: 'password' }] }));
  assert.ok(!needsVerification({ emailVerified: true, providerData: [{ providerId: 'password' }] }));
  assert.ok(!needsVerification({ emailVerified: false, providerData: [{ providerId: 'google.com' }] }));
  assert.ok(!needsVerification(null));
});
