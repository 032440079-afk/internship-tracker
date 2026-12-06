// Yerel API: Worker'ı Node'da 8787'de çalıştırır ve Firestore/Auth emulator'a bağlar (canlıya dokunmaz).
// Önce: npm --prefix worker run build. Gerçek AI denemek için anahtar worker/.dev.vars dosyasında (git'e girmez):
//   ANTHROPIC_API_KEY=…   (ya da NVIDIA_API_KEY=…). Dosya yoksa AI çağrıları "yapay zekâya ulaşılamadı" döner.
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { createServer } from 'node:http';
import worker from '../lib/index.js';

const DEV_VARS = new URL('../.dev.vars', import.meta.url);
// Eskiden loadEnvFile kullanılıyordu; o, kabukta (ör. ~/.zshrc) zaten tanımlı değişkeni ezmez ve eski bir anahtar
// sessizce kazanırdı. Artık .dev.vars her zaman önceliklidir.
if (existsSync(DEV_VARS)) Object.assign(process.env, parseEnv(readFileSync(DEV_VARS, 'utf8')));

const ENV = {
  FIREBASE_PROJECT_ID: 'demo-intern',
  ALLOWED_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  NVIDIA_API_KEY: process.env.NVIDIA_API_KEY,
  AI_PROVIDER: process.env.AI_PROVIDER,
  // Gmail bağlantısını yerelde denemek için (.dev.vars): Web istemcisinin yönlendirme URI'lerine bu adres de eklenmeli
  GOOGLE_WEB_CLIENT_ID: process.env.GOOGLE_WEB_CLIENT_ID,
  GOOGLE_WEB_CLIENT_SECRET: process.env.GOOGLE_WEB_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI: 'http://127.0.0.1:8787/google/callback',
  SITE_URL: 'http://localhost:5173',
};
console.log(`AI anahtarı: ${ENV.ANTHROPIC_API_KEY ? 'Anthropic' : ENV.NVIDIA_API_KEY ? 'NVIDIA' : 'yok'}`);

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request(`http://${req.headers.host}${req.url}`, {
    method: req.method, headers: req.headers,
    body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  const r = await worker.fetch(request, ENV);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8787, '127.0.0.1', () => console.log('Intern API (yerel): http://127.0.0.1:8787'));
