#!/usr/bin/env node
/*
 * Cloudflare Secrets'ı elle girmek için yerel form: http://127.0.0.1:53682
 * Neden: `npx wrangler secret put` her sırrı tek tek soruyor; burada yapıştırıp tek düğmeyle yazılır.
 * Boş bırakılan alana dokunulmaz, dolu olan eklenir ya da üzerine yazılır. Değerler wrangler'a stdin ile
 * gider; ekrana, dosyaya, log'a yazılmaz. Yalnızca 127.0.0.1'de dinler, her istek sayfadaki tek kullanımlık
 * anahtarı ister (başka sitenin bu forma istek atmasını engeller).
 *
 * Google: istemci kimliği ve sırrı girildikten sonra "Google izni al" yenileme token'ını alıp doğrudan
 * Cloudflare'e yazar (eskiden google-oauth.mjs token'ı terminale basıyordu, elle kopyalanıyordu).
 * Bu yüzden port 53682: Google'ın geri dönüş adresi bu sunucunun /callback'i.
 *
 * Yerel: Cloudflare sırları geri okunamaz, yerel API (dev-server.mjs) onlara ulaşamaz. "Yerel" ya da "İkisi de"
 * seçilirse değer worker/.dev.vars'a da yazılır (git'e girmez, yalnızca sahibi okur: 0600); dosyadaki diğer
 * satırlar korunur.
 *
 *   node worker/scripts/secrets-form.mjs
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PORT = 53682;
const HOST = '127.0.0.1';
const WORKER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSRF = randomBytes(24).toString('hex');
const REDIRECT = `http://${HOST}:${PORT}/callback`;
const SCOPES = ['https://www.googleapis.com/auth/gmail.compose', 'https://www.googleapis.com/auth/drive.readonly'];

const FIELDS = [
  { name: 'ANTHROPIC_API_KEY', label: 'Anthropic API anahtarı', hint: 'console.anthropic.com → API Keys (sk-ant-…)' },
  { name: 'NVIDIA_API_KEY', label: 'NVIDIA API anahtarı (yedek)', hint: 'build.nvidia.com (nvapi-…) — isteğe bağlı' },
  { name: 'GOOGLE_OAUTH_CLIENT_ID', label: 'Google OAuth istemci kimliği', hint: '….apps.googleusercontent.com' },
  { name: 'GOOGLE_OAUTH_CLIENT_SECRET', label: 'Google OAuth istemci sırrı', hint: 'GOCSPX-…' },
  { name: 'GOOGLE_OAUTH_REFRESH_TOKEN', label: 'Google yenileme token\'ı', hint: 'Elle girme: aşağıdaki "Google izni al" doldurur' },
  // Üyelerin kendi Gmail bağlantısı: Web uygulaması istemcisi (Masaüstü istemcisinden ayrı)
  { name: 'GOOGLE_WEB_CLIENT_ID', label: 'Google Web istemci kimliği (üyelerin Gmail\'i)', hint: '….apps.googleusercontent.com' },
  { name: 'GOOGLE_WEB_CLIENT_SECRET', label: 'Google Web istemci sırrı (üyelerin Gmail\'i)', hint: 'GOCSPX-…' },
];
const ALLOWED = new Set(FIELDS.map((f) => f.name));

const DEV_VARS = path.join(WORKER_DIR, '.dev.vars');

/** .dev.vars'taki anahtar adları (değerler okunmaz, yalnızca var mı) */
function localNames() {
  if (!existsSync(DEV_VARS)) return new Set();
  return new Set(readFileSync(DEV_VARS, 'utf8').split('\n').map((l) => l.split('=')[0].trim()).filter(Boolean));
}

/** .dev.vars'a yazar: aynı ad varsa satırı değiştirir, yoksa ekler */
function putLocal(name, value) {
  if (/[\r\n]/.test(value)) return 'değer birden çok satır olamaz';
  const lines = existsSync(DEV_VARS) ? readFileSync(DEV_VARS, 'utf8').split('\n').filter((l) => l.trim()) : [];
  const i = lines.findIndex((l) => l.split('=')[0].trim() === name);
  if (i >= 0) lines[i] = `${name}=${value}`; else lines.push(`${name}=${value}`);
  writeFileSync(DEV_VARS, lines.join('\n') + '\n', { mode: 0o600 });
  chmodSync(DEV_VARS, 0o600);
  console.log(`✓ ${name} (yerel)`);
  return null;
}

// OAuth akışı için istemci bilgisi yalnızca bellekte tutulur
let google = null;
let lastMessage = '';

function run(args, input) {
  return new Promise((resolve) => {
    const p = spawn('npx', ['wrangler', ...args], { cwd: WORKER_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ ok: code === 0, out }));
    if (input !== undefined) p.stdin.end(input); else p.stdin.end();
  });
}

async function putSecret(name, value) {
  const r = await run(['secret', 'put', name], value);
  // wrangler çıktısında değer yok; yine de güvenli tarafta kalmak için yalnızca son satırları gösteriyoruz
  console.log(`${r.ok ? '✓' : '✗'} ${name}`);
  return r.ok ? null : r.out.split('\n').filter(Boolean).slice(-3).join(' ');
}

async function existing() {
  const r = await run(['secret', 'list', '--format', 'json']);
  try { return new Set(JSON.parse(r.out.slice(r.out.indexOf('['))).map((s) => s.name)); }
  catch { return null; }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function page() {
  const have = await existing();
  const local = localNames();
  const rows = FIELDS.map((f) => {
    const st = (have === null ? '<span class="s">Cloudflare: ?</span>'
      : have.has(f.name) ? '<span class="s ok">Cloudflare: kayıtlı</span>'
      : '<span class="s no">Cloudflare: yok</span>')
      + (local.has(f.name) ? '<span class="s ok">yerel: kayıtlı</span>' : '<span class="s no">yerel: yok</span>');
    return `<label><b>${f.label}</b> <code>${f.name}</code> ${st}
      <input type="password" name="${f.name}" autocomplete="off" spellcheck="false" placeholder="${esc(f.hint)}"></label>`;
  }).join('');
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Intern · sırlar</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
 body{font:15px system-ui;max-width:640px;margin:40px auto;padding:0 16px;color:#222;background:#fafafa}
 label{display:block;margin:14px 0} input{display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:9px;font:14px ui-monospace,monospace;border:1px solid #ccc;border-radius:6px}
 code{font-size:12px;color:#666} .s{font-size:12px;margin-left:6px} .ok{color:#18794e} .no{color:#b54708}
 button{padding:10px 16px;font-size:15px;border-radius:6px;border:0;background:#222;color:#fff;cursor:pointer;margin-right:8px}
 button.alt{background:#fff;color:#222;border:1px solid #222} .msg{padding:10px;border-radius:6px;background:#eef;white-space:pre-wrap}
 small{color:#666} fieldset{border:1px solid #ddd;border-radius:6px;margin:16px 0;padding:8px 12px}
 label.r{margin:6px 0} label.r input{display:inline;width:auto;margin:0 6px 0 0}
</style>
<h1>Cloudflare sırları</h1>
<p><small>Worker: <code>intern-api</code>. Boş alanlara dokunulmaz, doluysa eklenir ya da güncellenir. Değerler yalnızca bu bilgisayarda kalır: wrangler'a ya da yerel dosyaya gider, ekrana yazılmaz.</small></p>
${lastMessage ? `<p class="msg">${esc(lastMessage)}</p>` : ''}
<form method="post" action="/save">
 <input type="hidden" name="csrf" value="${CSRF}">
 ${rows}
 <fieldset><legend>Nereye yazılsın</legend>
  <label class="r"><input type="radio" name="target" value="cloudflare" checked> Cloudflare (canlı Worker)</label>
  <label class="r"><input type="radio" name="target" value="local"> Yerel (<code>worker/.dev.vars</code>, yerelde AI denemek için)</label>
  <label class="r"><input type="radio" name="target" value="both"> İkisi de</label>
 </fieldset>
 <button type="submit">Kaydet</button>
 <button type="submit" class="alt" formaction="/google">Google izni al (yenileme token'ı)</button>
</form>
<p><small>"Google izni al": önce istemci kimliği ve sırrını doldur. Google'da OAuth istemcisi türü <b>Masaüstü uygulaması</b> olmalı;
"Google bu uygulamayı doğrulamadı" uyarısında Gelişmiş → devam et. İzin ekranı test modundaysa token 7 günde düşer.</small></p>
<p><small>İş bitince terminalde Ctrl+C ile kapat.</small></p>
</html>`;
}

function readForm(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 64_000) req.destroy(); });
    req.on('end', () => resolve(new URLSearchParams(body)));
  });
}

function redirectHome(res) { res.writeHead(303, { Location: '/' }); res.end(); }

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${HOST}:${PORT}`);
  // Başka adla (ör. DNS rebinding) gelen istekleri reddet
  if (req.headers.host !== `${HOST}:${PORT}`) { res.writeHead(403); res.end(); return; }

  if (req.method === 'GET' && u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(await page());
    return;
  }

  if (req.method === 'POST' && (u.pathname === '/save' || u.pathname === '/google')) {
    const f = await readForm(req);
    if (f.get('csrf') !== CSRF) { res.writeHead(403); res.end('Geçersiz istek'); return; }
    const done = [];
    const errors = [];
    const target = ['local', 'both'].includes(f.get('target')) ? f.get('target') : 'cloudflare';
    for (const [k, v] of f) {
      const val = v.trim();
      if (!ALLOWED.has(k) || !val) continue;
      if (target !== 'local') {
        const err = await putSecret(k, val);
        if (err) errors.push(`${k} (Cloudflare): ${err}`); else done.push(`${k} (Cloudflare)`);
      }
      if (target !== 'cloudflare') {
        const err = putLocal(k, val);
        if (err) errors.push(`${k} (yerel): ${err}`); else done.push(`${k} (yerel)`);
      }
    }
    if (u.pathname === '/google') {
      const id = f.get('GOOGLE_OAUTH_CLIENT_ID')?.trim();
      const secret = f.get('GOOGLE_OAUTH_CLIENT_SECRET')?.trim();
      if (!id || !secret) {
        lastMessage = 'Google izni için istemci kimliği ve sırrı bu formda dolu olmalı.';
        redirectHome(res);
        return;
      }
      google = { id, secret, state: randomBytes(16).toString('hex') };
      const auth = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: id, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES.join(' '),
        access_type: 'offline', prompt: 'consent', state: google.state,
      });
      res.writeHead(303, { Location: auth });
      res.end();
      return;
    }
    lastMessage = [done.length ? `Yazıldı: ${done.join(', ')}` : 'Doldurulmuş alan yoktu.', ...errors].join('\n');
    redirectHome(res);
    return;
  }

  if (req.method === 'GET' && u.pathname === '/callback') {
    if (!google || u.searchParams.get('state') !== google.state) { lastMessage = 'Google dönüşü tanınmadı, yeniden dene.'; redirectHome(res); return; }
    const code = u.searchParams.get('code');
    if (!code) { lastMessage = 'Google izni verilmedi.'; redirectHome(res); return; }
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: google.id, client_secret: google.secret, redirect_uri: REDIRECT, grant_type: 'authorization_code' }),
    });
    const j = await r.json().catch(() => ({}));
    google = null;
    if (!j.refresh_token) {
      lastMessage = `Yenileme token'ı gelmedi: ${j.error ?? r.status} ${j.error_description ?? ''}`;
    } else {
      const err = await putSecret('GOOGLE_OAUTH_REFRESH_TOKEN', j.refresh_token);
      lastMessage = err ? `GOOGLE_OAUTH_REFRESH_TOKEN yazılamadı: ${err}` : 'Google izni alındı, GOOGLE_OAUTH_REFRESH_TOKEN yazıldı.';
    }
    redirectHome(res);
    return;
  }

  res.writeHead(404); res.end();
});

server.listen(PORT, HOST, () => {
  console.log(`Sır formu: http://${HOST}:${PORT}  (kapatmak için Ctrl+C)`);
});
