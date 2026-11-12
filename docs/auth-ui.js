/*
 * Giriş / kayıt / şifre sıfırlama penceresi.
 *
 * Eskiden yalnızca "Google ile giriş" vardı. Şimdi e-posta + şifre ile giriş, kayıt, şifre sıfırlama ve
 * e-posta doğrulama da var. Firestore kuralları e-postanın doğrulanmış olmasını ve izinli listede (allowed)
 * bulunmasını şart koştuğu için: kayıt olmak tek başına panoya erişim vermez, doğrulama + izin gerekir.
 *
 * Firebase çağrıları kısa ve ayrı tutuldu; saf yardımcılar (mesajlar, şifre kuralları) Node'da test edilir.
 */
(function (root) {
  'use strict';

  const BAD_CRED = 'E-posta ya da şifre hatalı.';
  const MESSAGES = {
    'auth/invalid-email': 'E-posta adresi geçerli görünmüyor.',
    'auth/missing-email': 'E-posta adresini yaz.',
    'auth/user-disabled': 'Bu hesap devre dışı bırakılmış.',
    'auth/user-not-found': BAD_CRED,
    'auth/wrong-password': BAD_CRED,
    'auth/invalid-credential': BAD_CRED,
    'auth/invalid-login-credentials': BAD_CRED,
    'auth/email-already-in-use': 'Bu e-posta ile zaten bir hesap var. Giriş yapmayı ya da "Şifremi unuttum"u dene.',
    'auth/weak-password': 'Şifre çok zayıf. En az 8 karakter, harf ve rakam kullan.',
    'auth/too-many-requests': 'Çok fazla deneme yapıldı. Birkaç dakika bekleyip tekrar dene.',
    'auth/network-request-failed': 'Bağlantı kurulamadı. İnternetini kontrol et.',
    'auth/operation-not-allowed': 'E-posta ile giriş bu projede henüz açılmamış (Firebase Konsolu > Authentication > Sign-in method > E-posta/Şifre).',
    'auth/popup-blocked': 'Tarayıcı giriş penceresini engelledi. Bu site için açılır pencerelere izin ver.',
    'auth/popup-closed-by-user': '',
    'auth/cancelled-popup-request': '',
    'auth/account-exists-with-different-credential': 'Bu e-posta başka bir giriş yöntemiyle kayıtlı. Önceki yöntemle giriş yap.',
  };

  function messageFor(code) {
    if (Object.prototype.hasOwnProperty.call(MESSAGES, code)) return MESSAGES[code];
    return 'Bir hata oluştu' + (code ? ' (' + code + ')' : '') + '. Tekrar dene.';
  }

  const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());

  /** Şifre kuralları: en az 8 karakter, harf ve rakam, çok yaygın şifre olmasın. */
  function passwordIssues(pw) {
    const issues = [];
    pw = String(pw || '');
    if (pw.length < 8) issues.push('En az 8 karakter');
    if (!/\p{L}/u.test(pw)) issues.push('En az bir harf');
    if (!/\d/.test(pw)) issues.push('En az bir rakam');
    if (/^(12345678|123456789|password|qwerty|11111111|abc12345|iloveyou|sifre123)/i.test(pw)) issues.push('Çok yaygın bir şifre');
    return issues;
  }

  /** 0–4 arası kaba güç ölçüsü (yalnızca renk çubuğu için). */
  function passwordStrength(pw) {
    pw = String(pw || '');
    if (passwordIssues(pw).length) return pw.length ? 1 : 0;
    let n = 2;
    if (pw.length >= 12) n++;
    if (/[^\p{L}\d]/u.test(pw) || (/\p{Ll}/u.test(pw) && /\p{Lu}/u.test(pw))) n++;
    return Math.min(4, n);
  }

  const needsVerification = u => !!(u && !u.emailVerified && (u.providerData || []).some(p => p.providerId === 'password'));

  const api = { messageFor, validEmail, passwordIssues, passwordStrength, needsVerification };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ---------- Arayüz (yalnızca tarayıcı) ----------
  let opts = null, dlg = null, body = null, mode = 'signin', busy = false, cooldownUntil = 0, timer = null;
  const COOLDOWN_MS = 60000;

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function styles() {
    if (document.getElementById('au-css')) return;
    const css = el('style'); css.id = 'au-css';
    css.textContent =
      '.aud{border:1px solid var(--line);background:var(--panel);color:var(--text);border-radius:14px;padding:0;max-width:400px;width:calc(100% - 24px)}' +
      '.aud::backdrop{background:#000a}.aud .in{padding:20px}' +
      '.aud h2{margin:0 0 4px;font-size:19px}.aud .sub{color:var(--muted);font-size:13px;margin:0 0 14px}' +
      '.autabs{display:flex;gap:4px;background:var(--panel2);border-radius:10px;padding:3px;margin-bottom:14px}' +
      '.autab{flex:1;border:0;background:transparent;color:var(--muted);border-radius:8px;padding:8px;font-size:14px;cursor:pointer}' +
      '.autab[aria-selected=true]{background:var(--panel);color:var(--text);font-weight:600}' +
      '.aud label{display:block;font-size:13px;color:var(--muted);margin:10px 0 4px}' +
      '.aud input[type=email],.aud input[type=password],.aud input[type=text]{width:100%;padding:10px 11px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--text);font-size:15px}' +
      '.aud input[aria-invalid=true]{border-color:var(--red)}' +
      '.aupw{position:relative}.aupw input{padding-right:64px}' +
      '.aupw button{position:absolute;right:6px;top:50%;transform:translateY(-50%);border:0;background:transparent;color:var(--accent);font-size:12px;cursor:pointer;padding:6px}' +
      '.aumeter{display:flex;gap:4px;margin:8px 0 2px}.aumeter i{flex:1;height:4px;border-radius:2px;background:var(--line)}' +
      '.aumeter i.on1{background:var(--red)}.aumeter i.on2{background:var(--yellow)}.aumeter i.on3,.aumeter i.on4{background:var(--green)}' +
      '.auhint{font-size:12px;color:var(--muted);margin-top:4px}.auhint .bad{color:var(--red)}' +
      '.aumsg{margin-top:12px;font-size:13px;border-radius:8px;padding:9px 11px;border:1px solid var(--line)}' +
      '.aumsg.err{border-color:#5a2a2a;color:#f3b4b4}.aumsg.ok{border-color:#1f4a35;color:#9fe0bf}' +
      '.aud .full{width:100%;margin-top:14px;padding:10px;font-size:15px}' +
      '.aulink{background:none;border:0;color:var(--accent);cursor:pointer;font-size:13px;padding:6px 0}' +
      '.audiv{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12px;margin:14px 0 4px}.audiv:before,.audiv:after{content:"";flex:1;height:1px;background:var(--line)}' +
      '.auclose{float:right}';
    document.head.appendChild(css);
  }

  function ensureDialog() {
    if (dlg) return;
    styles();
    dlg = el('dialog', 'aud');
    dlg.setAttribute('aria-labelledby', 'au-title');
    const inner = el('div', 'in');
    const x = el('button', 'btn small auclose', 'Kapat'); x.onclick = close;
    body = el('div');
    inner.append(x, body);
    dlg.appendChild(inner);
    document.body.appendChild(dlg);
    dlg.addEventListener('close', () => { if (timer) { clearInterval(timer); timer = null; } });
  }

  function msg(text, kind) {
    const box = body.querySelector('.aumsg') || body.appendChild(el('div', 'aumsg'));
    box.className = 'aumsg ' + (kind || 'err'); box.setAttribute('role', kind === 'ok' ? 'status' : 'alert');
    box.textContent = text; box.hidden = !text;
  }

  // Düğme işlem sırasında ekrandan kalkmış olabilir (örn. kayıttan sonra ekran değişir); bayrak yine de sıfırlanmalı.
  function setBusy(btn, on, label) { busy = on; if (btn.isConnected) { btn.disabled = on; btn.textContent = on ? 'Lütfen bekle…' : label; } }

  function field(label, type, name, autocomplete) {
    const wrap = el('div'); const id = 'au-' + name;
    const l = el('label', '', label); l.htmlFor = id;
    const input = el('input'); input.type = type; input.id = id; input.name = name; input.autocomplete = autocomplete;
    if (type === 'email') { input.inputMode = 'email'; input.autocapitalize = 'off'; input.spellcheck = false; }
    input.required = true;
    wrap.append(l, input);
    return { wrap, input };
  }
  function pwField(label, name, autocomplete) {
    const f = field(label, 'password', name, autocomplete);
    const box = el('div', 'aupw'); f.wrap.replaceChild(box, f.input); box.appendChild(f.input);
    const t = el('button', '', 'Göster'); t.type = 'button'; t.setAttribute('aria-label', 'Şifreyi göster');
    t.onclick = () => { const show = f.input.type === 'password'; f.input.type = show ? 'text' : 'password'; t.textContent = show ? 'Gizle' : 'Göster'; t.setAttribute('aria-label', show ? 'Şifreyi gizle' : 'Şifreyi göster'); };
    box.appendChild(t);
    return f;
  }
  const invalid = (input, on) => input.setAttribute('aria-invalid', on ? 'true' : 'false');

  function header(title, sub) {
    const h = el('h2', '', title); h.id = 'au-title';
    return [h, el('p', 'sub', sub)];
  }

  function tabs() {
    const bar = el('div', 'autabs'); bar.setAttribute('role', 'tablist');
    for (const [m, label] of [['signin', 'Giriş yap'], ['signup', 'Kaydol']]) {
      const b = el('button', 'autab', label); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(mode === m));
      b.onclick = () => { mode = m; render(); };
      bar.appendChild(b);
    }
    return bar;
  }

  function googleBlock() {
    const frag = document.createDocumentFragment();
    const g = el('button', 'btn full', 'Google ile devam et'); g.type = 'button';
    g.onclick = () => { opts.google && opts.google(); };
    frag.append(g, el('div', 'audiv', 'veya e-posta ile'));
    return frag;
  }

  function render() {
    body.replaceChildren();
    if (mode === 'signin' || mode === 'signup') renderForm();
    else if (mode === 'reset') renderReset();
    else if (mode === 'verify') renderVerify();
    const first = body.querySelector('input'); if (first) setTimeout(() => first.focus(), 30);
  }

  function renderForm() {
    const signup = mode === 'signup';
    body.append(...header(signup ? 'Hesap oluştur' : 'Giriş yap', signup ? 'E-posta ve şifrenle kaydol.' : 'Başvurularını takip etmek için giriş yap.'), tabs(), googleBlock());
    const form = el('form'); form.noValidate = true;
    const em = field('E-posta', 'email', 'email', 'email');
    const pw = pwField('Şifre', 'password', signup ? 'new-password' : 'current-password');
    form.append(em.wrap, pw.wrap);
    let pw2 = null, meter = null, hint = null;
    if (signup) {
      meter = el('div', 'aumeter'); for (let i = 0; i < 4; i++) meter.appendChild(el('i'));
      hint = el('div', 'auhint', 'En az 8 karakter, en az bir harf ve bir rakam.');
      pw2 = pwField('Şifre (tekrar)', 'password2', 'new-password');
      pw.wrap.append(meter, hint);
      form.appendChild(pw2.wrap);
      pw.input.oninput = () => {
        const s = passwordStrength(pw.input.value), iss = passwordIssues(pw.input.value);
        [...meter.children].forEach((c, i) => { c.className = i < s ? 'on' + s : ''; });
        hint.replaceChildren(document.createTextNode(pw.input.value && iss.length ? 'Eksik: ' : 'En az 8 karakter, en az bir harf ve bir rakam.'));
        if (pw.input.value && iss.length) { const b = el('span', 'bad', iss.map((x, i) => i ? x.charAt(0).toLocaleLowerCase('tr') + x.slice(1) : x).join(', ')); hint.appendChild(b); }
      };
    }
    const submit = el('button', 'btn primary full', signup ? 'Kaydol' : 'Giriş yap'); submit.type = 'submit';
    form.appendChild(submit);
    if (!signup) { const f = el('button', 'aulink', 'Şifremi unuttum'); f.type = 'button'; f.onclick = () => { mode = 'reset'; render(); }; form.appendChild(f); }
    form.appendChild(el('div', 'aumsg')); form.lastChild.hidden = true;
    if (signup) form.appendChild(el('div', 'auhint', 'Kaydolmak tek başına yetmez: e-postanı doğrulaman ve panonun sahibinin seni izinli listeye eklemesi gerekir.'));
    body.appendChild(form);

    form.onsubmit = async e => {
      e.preventDefault(); if (busy) return;
      const email = em.input.value.trim(), pass = pw.input.value;
      invalid(em.input, false); invalid(pw.input, false); if (pw2) invalid(pw2.input, false);
      if (!validEmail(email)) { invalid(em.input, true); em.input.focus(); return msg(messageFor('auth/invalid-email')); }
      if (!pass) { invalid(pw.input, true); pw.input.focus(); return msg('Şifreni yaz.'); }
      if (signup) {
        const iss = passwordIssues(pass);
        if (iss.length) { invalid(pw.input, true); pw.input.focus(); return msg('Şifre yeterince güçlü değil: ' + iss.map((x, i) => i ? x.charAt(0).toLocaleLowerCase('tr') + x.slice(1) : x).join(', ') + '.'); }
        if (pass !== pw2.input.value) { invalid(pw2.input, true); pw2.input.focus(); return msg('Şifreler aynı değil.'); }
      }
      setBusy(submit, true, signup ? 'Kaydol' : 'Giriş yap'); msg('');
      try {
        if (signup) {
          const cred = await opts.auth.createUserWithEmailAndPassword(email, pass);
          try { await cred.user.sendEmailVerification(); cooldownUntil = Date.now() + COOLDOWN_MS; } catch (err) { /* doğrulama ekranında tekrar gönderilebilir */ }
          mode = 'verify'; render();
        } else {
          await opts.auth.signInWithEmailAndPassword(email, pass);
          // Başarılıysa onAuthStateChanged pencereyi kapatır ya da doğrulama ekranına geçirir.
        }
      } catch (err) {
        msg(messageFor(err && err.code) || 'Giriş yapılamadı.');
      } finally { setBusy(submit, false, signup ? 'Kaydol' : 'Giriş yap'); }
    };
  }

  function renderReset() {
    body.append(...header('Şifreni sıfırla', 'E-postanı yaz, sıfırlama bağlantısını gönderelim.'));
    const form = el('form'); form.noValidate = true;
    const em = field('E-posta', 'email', 'reset-email', 'email');
    const submit = el('button', 'btn primary full', 'Sıfırlama bağlantısı gönder'); submit.type = 'submit';
    const back = el('button', 'aulink', '← Girişe dön'); back.type = 'button'; back.onclick = () => { mode = 'signin'; render(); };
    form.append(em.wrap, submit, back, el('div', 'aumsg')); form.lastChild.hidden = true;
    body.appendChild(form);
    form.onsubmit = async e => {
      e.preventDefault(); if (busy) return;
      const email = em.input.value.trim(); invalid(em.input, false);
      if (!validEmail(email)) { invalid(em.input, true); em.input.focus(); return msg(messageFor('auth/invalid-email')); }
      setBusy(submit, true, 'Sıfırlama bağlantısı gönder'); msg('');
      try { await opts.auth.sendPasswordResetEmail(email); }
      catch (err) {
        // Hesap var/yok bilgisini sızdırmamak için "kullanıcı yok" da aynı mesajı gösterir.
        if (err && err.code && err.code !== 'auth/user-not-found') { setBusy(submit, false, 'Sıfırlama bağlantısı gönder'); return msg(messageFor(err.code)); }
      }
      setBusy(submit, false, 'Sıfırlama bağlantısı gönder');
      msg('Bu e-posta ile bir hesap varsa sıfırlama bağlantısını gönderdik. Gelmezse spam klasörüne de bak.', 'ok');
    };
  }

  function renderVerify() {
    const u = opts.auth.currentUser;
    body.append(...header('E-postanı doğrula', ''));
    body.lastChild.textContent = (u ? u.email : 'E-posta adresine') + ' adresine bir doğrulama bağlantısı gönderdik. Bağlantıya tıkla, sonra aşağıdaki düğmeye bas.';
    const done = el('button', 'btn primary full', 'Doğruladım');
    const resend = el('button', 'btn full', 'Maili tekrar gönder');
    const out = el('button', 'aulink', 'Farklı bir hesapla giriş yap');
    body.append(done, resend, out, el('div', 'aumsg')); body.lastChild.hidden = true;
    const tick = () => {
      const left = Math.ceil((cooldownUntil - Date.now()) / 1000);
      resend.disabled = left > 0; resend.textContent = left > 0 ? 'Tekrar göndermek için ' + left + ' sn bekle' : 'Maili tekrar gönder';
    };
    tick(); if (timer) clearInterval(timer); timer = setInterval(tick, 1000);
    done.onclick = async () => {
      if (busy || !opts.auth.currentUser) return;
      setBusy(done, true, 'Doğruladım');
      try {
        await opts.auth.currentUser.reload();
        if (opts.auth.currentUser.emailVerified) { await opts.auth.currentUser.getIdToken(true); close(); opts.refresh && opts.refresh(); }
        else msg('E-postan henüz doğrulanmamış görünüyor. Bağlantıya tıkladığından emin ol (spam klasörüne de bak).');
      } catch (err) { msg(messageFor(err && err.code)); }
      finally { setBusy(done, false, 'Doğruladım'); }
    };
    resend.onclick = async () => {
      if (!opts.auth.currentUser) return;
      try { await opts.auth.currentUser.sendEmailVerification(); cooldownUntil = Date.now() + COOLDOWN_MS; tick(); msg('Doğrulama maili tekrar gönderildi.', 'ok'); }
      catch (err) { msg(messageFor(err && err.code)); }
    };
    out.onclick = async () => { await opts.auth.signOut(); mode = 'signin'; render(); };
  }

  function open(m) {
    if (!opts) return;
    ensureDialog(); mode = m || 'signin'; render();
    if (!dlg.open) dlg.showModal();
  }
  function close() { if (dlg && dlg.open) dlg.close(); }

  function showVerifyBanner(u) {
    if (!opts || !opts.banner) return;
    const safe = String(u.email).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    opts.banner('<b>' + safe + '</b> adresini doğrulaman gerekiyor. <button class="btn small" id="verifyOpen">Doğrulama adımını aç</button>');
    const b = document.getElementById('verifyOpen'); if (b) b.onclick = () => open('verify');
    if (!sessionStorageGet('au-verify-shown')) { sessionStorageSet('au-verify-shown', '1'); open('verify'); }
  }
  const sessionStorageGet = k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  const sessionStorageSet = (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* özel pencere */ } };

  root.AuthUI = Object.assign({}, api, {
    init(o) { opts = o; },
    open, close, showVerifyBanner,
  });
})(typeof window !== 'undefined' ? window : globalThis);
