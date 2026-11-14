/*
 * Pano dışındaki sayfalarda (CV kontrolü, fiyatlar, hesap) ortak Firebase girişi.
 * Site.ready → { auth, db } ya da Firebase ayarlanmamışsa null. Site.onUser(cb) giriş durumunu bildirir.
 * Sayfada #banner varsa doğrulama ve hata mesajları oraya yazılır.
 */
(function (root) {
  const listeners = [];
  let state = { user: undefined };

  function banner(html) {
    const b = document.getElementById('banner');
    if (!b) return;
    b.innerHTML = html || ''; b.hidden = !html;
  }

  function google(auth) {
    const provider = new root.firebase.auth.GoogleAuthProvider();
    auth.signInWithPopup(provider).catch(e => {
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') auth.signInWithRedirect(provider);
      else { const m = root.AuthUI ? root.AuthUI.messageFor(e.code) : 'Giriş yapılamadı.'; if (m) banner(m); }
    });
  }

  const ready = fetch('/__/firebase/init.json')
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(cfg => {
      root.firebase.initializeApp(cfg);
      const auth = root.firebase.auth(); auth.languageCode = 'tr';
      const db = root.firebase.firestore ? root.firebase.firestore() : null;
      if (root.AuthUI) root.AuthUI.init({ auth, google: () => google(auth), banner, refresh: () => emit(auth.currentUser) });
      auth.onAuthStateChanged(emit);
      return { auth, db };
    })
    .catch(() => { emit(null); return null; });

  function emit(u) {
    state.user = u;
    if (u && root.AuthUI && root.AuthUI.needsVerification(u)) root.AuthUI.showVerifyBanner(u);
    else if (u && root.AuthUI) root.AuthUI.close();
    listeners.forEach(cb => { try { cb(u); } catch (e) { console.error(e); } });
  }

  root.Site = {
    ready,
    banner,
    onUser(cb) { listeners.push(cb); if (state.user !== undefined) cb(state.user); },
    openAuth(mode) { if (root.AuthUI) root.AuthUI.open(mode || 'signin'); },
    verified(u) { return !!(u && !(root.AuthUI && root.AuthUI.needsVerification(u))); },
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    /** Worker'a giriş belirteciyle POST. */
    async api(path, body) {
      const cfg = root.APP_CONFIG || {};
      if (!cfg.apiUrl) throw Object.assign(new Error('Sunucu ayarlanmadı'), { status: 0 });
      const u = (await ready) && root.firebase.auth().currentUser;
      if (!u) throw Object.assign(new Error('Giriş gerekli'), { status: 401 });
      const r = await fetch(cfg.apiUrl.replace(/\/$/, '') + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await u.getIdToken() },
        body: JSON.stringify(body || {}),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || ('HTTP ' + r.status)), { status: r.status });
      return j;
    },
    /** Kullanıcının abonelik kaydı (yoksa null). */
    async entitlement(u) {
      const s = await ready;
      if (!s || !s.db || !u) return null;
      const d = await s.db.collection('entitlements').doc(u.uid).get();
      if (!d.exists) return null;
      const e = d.data();
      const until = e.validUntil && e.validUntil.toDate ? e.validUntil.toDate() : null;
      const cancelAt = e.cancelAt && e.cancelAt.toDate ? e.cancelAt.toDate() : null;
      return Object.assign({}, e, { validUntil: until, cancelAt, active: !!(until && until > new Date()) });
    },
  };
})(window);
