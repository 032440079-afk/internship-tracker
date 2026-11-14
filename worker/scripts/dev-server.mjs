// Yerel API: Worker'ı Node'da 8787'de çalıştırır ve Firestore/Auth emulator'a bağlar (canlıya dokunmaz).
// Önce: npm --prefix worker run build. Gerçek AI denemek için: ANTHROPIC_API_KEY=... ortam değişkeni (git'e girmez).
import { createServer } from 'node:http';
import worker from '../lib/index.js';

const ENV = {
  FIREBASE_PROJECT_ID: 'demo-intern',
  ALLOWED_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
};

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
