#!/usr/bin/env node
/*
 * Başvuru asistanı için TEK SEFERLİK Google izni: kurucunun Gmail'inde taslak oluşturma ve Drive'daki CV'yi okuma.
 * Çıktı olarak bir yenileme token'ı (refresh token) basar; o da Cloudflare Secrets'a girilir. Token sohbete,
 * koda ya da git'e yazılmaz.
 *
 * Önce Google Cloud Console'da (proje internshipeu-d40b7):
 *   1. "Gmail API" ve "Google Drive API"yi etkinleştir.
 *   2. OAuth izin ekranı: External, kendini test kullanıcısı ekle; sonra "Publish app" (yayında) yap.
 *      Test modunda kalırsa yenileme token'ı 7 günde düşer.
 *   3. Kimlik bilgileri → OAuth istemci kimliği → Uygulama türü "Masaüstü uygulaması".
 * Sonra:
 *   GOOGLE_OAUTH_CLIENT_ID=... GOOGLE_OAUTH_CLIENT_SECRET=... node worker/scripts/google-oauth.mjs
 * Tarayıcıda izin ver ("Google bu uygulamayı doğrulamadı" uyarısında Gelişmiş → devam et; uygulama senin).
 */
import http from 'node:http';

const id = process.env.GOOGLE_OAUTH_CLIENT_ID;
const secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
if (!id || !secret) {
  console.error('GOOGLE_OAUTH_CLIENT_ID ve GOOGLE_OAUTH_CLIENT_SECRET ortam değişkenleri gerekli.');
  process.exit(1);
}
const PORT = 53682;
const redirect = `http://127.0.0.1:${PORT}/callback`;
const scopes = ['https://www.googleapis.com/auth/gmail.compose', 'https://www.googleapis.com/auth/drive.readonly'];
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: 'code', scope: scopes.join(' '),
  access_type: 'offline', prompt: 'consent',
});

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, redirect);
  if (u.pathname !== '/callback') { res.end(); return; }
  const code = u.searchParams.get('code');
  if (!code) { res.end('İzin verilmedi.'); server.close(); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code' }),
  });
  const j = await r.json();
  res.end(j.refresh_token ? 'Tamam, terminale dön.' : 'Hata, terminale bak.');
  server.close();
  if (!j.refresh_token) { console.error('Yenileme token\'ı gelmedi:', j); process.exit(1); }
  console.log('\nŞimdi şunları çalıştır (her biri değeri sorar):');
  console.log('  npx wrangler secret put GOOGLE_OAUTH_CLIENT_ID');
  console.log('  npx wrangler secret put GOOGLE_OAUTH_CLIENT_SECRET');
  console.log('  npx wrangler secret put GOOGLE_OAUTH_REFRESH_TOKEN');
  console.log('\nGOOGLE_OAUTH_REFRESH_TOKEN değeri (kimseyle paylaşma):\n' + j.refresh_token + '\n');
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('Bu adresi tarayıcıda aç ve izin ver:\n\n' + url + '\n');
});
