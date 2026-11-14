"""
Firestore'daki ilanlari okuyup tek dosyalik bir web paneli (legacy/site/index.html) uretir; Firebase Hosting'de yayinlanir.

Sayfa herkese acik oldugu icin icine sadece herkese acik ilan bilgileri gomulur (baslik, sirket, konum, link, tarih).
Basvuru durumlari ve uygunluk skorlari sayfaya gomulmez: Google ile giris yapan izinli kullanicinin tarayicisi
bunlari dogrudan Firestore'dan okur (firestore.rules buna sadece ALLOWED_EMAILS'taki hesaplar icin izin verir).
Her kullanicinin durumlari ayridir: trackers/{email}/applications/{ilan_id}.
"""
import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from lib import store
from lib.filters import is_europe_location, is_non_internship_role, has_excluded_keyword, fix_mojibake
OUTPUT_PATH = "legacy/site/index.html"
# Kaynakta bu kadar gundur gorulmeyen ilan "kapanmis olabilir" sayilir: Yeni sekmesinde gosterilmez (basvurulanlar kalir).
# Sadece tum ilan listesini gezen kaynaklarda uygulanir; Arbeitsagentur / Arbeitnow gibi en yeni N sayfayi okuyan
# kaynaklarda eski ama acik ilanlar listeye girmeyebilir.
STALE_DAYS = 10
STALE_SOURCES = {"company_successfactors", "company_workday", "company_smartrecruiters", "company_greenhouse",
                 "company_amazon", "company_continental"}


def is_visible(d: dict) -> bool:
    """Sonradan eklenen filtreleri (Avrupa disi, alan disi, Werkstudent, sinif sarti...) eski kayitlara da uygular."""
    return is_europe_location(d.get("location", "")) and not is_non_internship_role(d.get("title", "")) \
        and not has_excluded_keyword(d.get("title", "")) and d.get("eligible") is not False


def is_stale(d: dict, stale_before: datetime | None = None) -> bool:
    """Tum listesini gezen bir kaynakta STALE_DAYS gundur gorulmeyen ilan."""
    stale_before = stale_before or datetime.now(timezone.utc) - timedelta(days=STALE_DAYS)
    last_seen = max((t for t in (d.get("scrapedAt"), d.get("lastSeen")) if t), default=None)
    return bool(last_seen and last_seen < stale_before and d.get("source") in STALE_SOURCES)


def _fetch_all_offers() -> list[dict]:
    store._init()
    docs = store._db.collection("offers").order_by("scrapedAt", direction="DESCENDING").stream()
    stale_before = datetime.now(timezone.utc) - timedelta(days=STALE_DAYS)
    offers = []
    for doc in docs:
        d = doc.to_dict()
        scraped = d.get("scrapedAt")
        if not is_visible(d):
            continue
        offers.append({
            "id": doc.id,
            "title": fix_mojibake(d.get("title", "")), "company": fix_mojibake(d.get("company", "")),
            "location": fix_mojibake(d.get("location", "")), "source": d.get("source", ""),
            "url": d.get("url", ""), "scrapedAt": scraped.isoformat() if scraped else "",
            "postedDate": d.get("postedDate") or "", "postedApprox": bool(d.get("postedApprox")),
        })
        if is_stale(d, stale_before):
            offers[-1]["stale"] = True
    return offers


def asset_version(name: str) -> str:
    """legacy/site/ altindaki dosyanin icerik ozeti (ilk 10 hane).

    Firebase Hosting dosyalari 1 saat onbellekte tutuyor (max-age=3600). Eskiden ayni adla yayinlanan bir
    JS degisince tarayici bir saat boyunca yeni index.html ile eski JS'yi birlikte calistirabilirdi; artik
    adres "?v=<ozet>" ile degistigi icin icerik degisince tarayici yeni dosyayi ister.
    """
    path = os.path.join(os.path.dirname(OUTPUT_PATH), name)
    try:
        with open(path, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()[:10]
    except OSError:
        return "0"


def render(offers: list[dict], generated_at: str) -> str:
    # "</" kacisi: ilan basliginda "</script>" olsa bile sayfa bozulmasin / kod calismasin
    data_json = json.dumps(offers, ensure_ascii=False).replace("</", "<\\/")
    return (HTML_TEMPLATE.replace("__DATA_JSON__", data_json)
            .replace("__V_AUTH__", asset_version("auth-ui.js"))
            .replace("__V_CV__", asset_version("cv-check.js"))
            .replace("__V_CONFIG__", asset_version("config.js"))
            .replace("__GENERATED_AT__", generated_at)
            .replace("__TOTAL__", str(sum(1 for o in offers if not o.get("stale")))))


def generate():
    offers = _fetch_all_offers()
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        f.write(render(offers, generated_at))
    stale = sum(1 for o in offers if o.get("stale"))
    print(f"[export_html] {len(offers)} ilan yazildi ({stale} tanesi {STALE_DAYS}+ gundur kaynakta yok) -> {OUTPUT_PATH}")


HTML_TEMPLATE = r"""<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Staj Panosu</title>
<style>
:root{--bg:#0f1117;--panel:#171a23;--panel2:#1d212c;--line:#272c38;--text:#e7e9ee;--muted:#8d94a5;--accent:#6ea8fe;
--green:#4cc38a;--yellow:#e5b64a;--red:#ef6b6b;--purple:#b48cf2}
*{box-sizing:border-box}
[hidden]{display:none !important}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;margin:0;background:var(--bg);color:var(--text)}
.wrap{max-width:920px;margin:0 auto;padding:16px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:6px}
h1{font-size:20px;margin:0}
.meta{color:var(--muted);font-size:13px;margin-bottom:14px}
.btn{border:1px solid var(--line);background:var(--panel2);color:var(--text);border-radius:8px;padding:7px 11px;font-size:13px;cursor:pointer;white-space:nowrap}
.btn:hover{border-color:#3a4152}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#0b1020;font-weight:600}
.btn.small{padding:5px 9px;font-size:12px}
#cvcheck{margin-left:auto}
.links{display:flex;gap:14px;flex-wrap:wrap;font-size:14px;margin:0 0 10px}
.links a{color:var(--muted);text-decoration:none}.links a:hover{color:var(--text)}
footer{border-top:1px solid var(--line);margin-top:30px;padding:16px 0 26px;color:var(--muted);font-size:13px}
footer a{color:var(--muted);margin-right:12px;text-decoration:none;display:inline-block;margin-bottom:6px}
.banner a{color:var(--accent)}
.user{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:13px}
.banner{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:14px;color:var(--muted)}
.stats{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px}
.stat{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 14px;min-width:120px}
.stat b{display:block;font-size:20px;color:var(--text)}
.stat span{font-size:12px;color:var(--muted)}
.tabs{display:flex;gap:6px;overflow-x:auto;margin-bottom:12px;padding-bottom:2px}
.tab{border:1px solid var(--line);background:transparent;color:var(--muted);border-radius:999px;padding:7px 13px;font-size:14px;cursor:pointer;white-space:nowrap}
.tab.active{background:var(--panel2);color:var(--text);border-color:#3a4152}
.tab .n{color:var(--muted);margin-left:4px}
.controls{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.controls input,.controls select{padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--text);font-size:14px}
.controls input{flex:1;min-width:180px}
.count{color:var(--muted);font-size:13px;margin-bottom:8px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:10px;transition:opacity .25s}
.card.leaving{opacity:.2}
.top{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.title{font-size:15px;font-weight:600;color:var(--text);text-decoration:none;line-height:1.35}
.title:hover{color:var(--accent)}
.badges{display:flex;gap:6px;flex-shrink:0}
.badge{font-size:11px;font-weight:700;border-radius:6px;padding:3px 7px;white-space:nowrap}
.b-new{background:#21385f;color:#9cc3ff}
.b-hi{background:#173d2c;color:var(--green)}.b-mid{background:#3d3418;color:var(--yellow)}.b-lo{background:#3d1d1d;color:var(--red)}
.sub{color:var(--muted);font-size:13px;margin-top:4px}
.dates{color:var(--muted);font-size:12px;margin-top:3px}
.missing{margin-top:6px;display:flex;gap:5px;flex-wrap:wrap}
.chip{font-size:11px;border:1px solid var(--line);border-radius:999px;padding:2px 8px;color:var(--muted)}
.state{font-size:12px;margin-top:6px;color:var(--purple)}
.actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.more{display:block;margin:6px auto 30px}
.toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:#252a36;border:1px solid #3a4152;color:var(--text);
border-radius:10px;padding:10px 14px;font-size:14px;display:none;gap:12px;align-items:center;box-shadow:0 6px 24px #0008;z-index:10}
.toast button{background:none;border:none;color:var(--accent);font-weight:700;cursor:pointer;font-size:14px}
.empty{color:var(--muted);text-align:center;padding:30px 0}
@media (max-width:600px){.wrap{padding:12px}.stat{min-width:calc(50% - 5px)}.top{flex-direction:column}.badges{order:-1}}
</style></head>
<body><div class="wrap">
<header>
  <h1>🎯 Staj Panosu</h1>
  <button class="btn" id="cvcheck" hidden>📄 CV kontrolü</button>
  <div class="user" id="user"><button class="btn primary" id="login" hidden>Google ile giriş</button></div>
</header>
<nav class="links"><a href="/cv">Ücretsiz CV kontrolü</a><a href="/fiyatlar">Fiyatlar</a><a href="/hesap">Hesabım</a></nav>
<div class="meta">Son güncelleme: __GENERATED_AT__ · __TOTAL__ ilan · İlanlar şirketlerin ve iş sitelerinin herkese açık sayfalarından derlenir; başvuru ilgili sitede yapılır.</div>
<div class="banner" id="banner" hidden></div>
<div class="stats" id="stats" hidden></div>
<div class="tabs" id="tabs" hidden></div>
<div class="controls">
  <input type="text" id="search" placeholder="Başlık, şirket veya konum ara…">
  <select id="company"><option value="">Tüm şirketler</option></select>
  <select id="sort">
    <option value="posted">En yeni yayın</option>
    <option value="found">En yeni bulunan</option>
    <option value="fit" id="sortFit" hidden>En uygun (CV)</option>
  </select>
</div>
<div class="count" id="count"></div>
<div id="list"></div>
<button class="btn more" id="more" hidden>Daha fazla göster</button>
<footer><a href="/kosullar">Kullanım koşulları</a><a href="/gizlilik">Gizlilik</a><a href="/kvkk">KVKK aydınlatma</a><a href="/mesafeli-satis">Mesafeli satış</a><a href="/iade">İade ve cayma</a><a href="/iletisim">İletişim</a></footer>
</div>
<div class="toast" id="toast"><span id="toastText"></span><button id="undo">Geri al</button></div>

<script src="/auth-ui.js?v=__V_AUTH__"></script>
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js" integrity="sha384-AQ3POAMqIhwS81FrUH95ekxqBZHeP5tG2JfEL3+7GuTtfRLWnrRh32UxwzM+//A9" crossorigin="anonymous"></script>
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js" integrity="sha384-TnlRYaR4JYz/lpaGuaiU61PjNberSA4vjLjtF+oRC/IkohkJqnWxw5EmDSOt1vA1" crossorigin="anonymous"></script>
<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js" integrity="sha384-qn4Jh88HhJA8dplNQyGjOh9OGI4izVhrfj/qIFgaKcdgOE06pXqIKGlsCILZcLAC" crossorigin="anonymous"></script>
<script>
const DATA = __DATA_JSON__;
const BY_ID = Object.fromEntries(DATA.map(o => [o.id, o]));
const STATUS = {applied:'📨 Başvurdum', interview:'🗣 Görüşme', rejected:'❌ Red', offer:'🎉 Kabul', skip:'🙈 Gizlendi'};
const APPLIED = ['applied','interview','rejected','offer'];
const TABS = [
  {key:'new', label:'Yeni', has: (s, o) => !s && !o.stale},  // kaynakta artik gorunmeyenler Yeni'de yok
  {key:'applied', label:'Başvurdum', has: s => s === 'applied'},
  {key:'interview', label:'Görüşme', has: s => s === 'interview'},
  {key:'done', label:'Sonuçlanan', has: s => s === 'rejected' || s === 'offer'},
  {key:'skip', label:'Gizlenen', has: s => s === 'skip'},
];
const ACTIONS = {  // sekmeye gore kart butonlari
  new: ['applied', 'skip'], applied: ['interview', 'rejected', 'offer', 'reset'],
  interview: ['offer', 'rejected', 'reset'], done: ['reset'], skip: ['reset'],
};
const LABEL = {applied:'📨 Başvurdum', skip:'🙈 İlgilenmiyorum', interview:'🗣 Görüşme', rejected:'❌ Red', offer:'🎉 Kabul', reset:'↩ Yeni\'ye al'};
const $ = id => document.getElementById(id);
let db = null, user = null, profile = -1, apps = {}, matches = {}, docs = {}, tab = 'new', shown = 60, lastVisit = '', undoFn = null;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '#';
const store = {get(k){try{return localStorage.getItem(k)}catch(e){return null}}, set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const MONTHS = ['Oca','Şub','Mar','Nis','May','Haz','Tem','Ağu','Eyl','Eki','Kas','Ara'];
function daysAgo(iso){ if(!iso) return null; const d = new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso); return Math.max(0, Math.floor((Date.now() - d) / 864e5)); }
function fmt(iso){ const d = new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; }
function rel(n){ return n === 0 ? 'bugün' : n === 1 ? 'dün' : n + ' gün önce'; }
const statusOf = id => apps[id] && apps[id].status;

function dateLine(o){
  if (o.postedDate) {
    const n = daysAgo(o.postedDate);
    return '📅 Yayın: ' + (o.postedApprox ? '30+ gün önce' : rel(n) + ' (' + fmt(o.postedDate) + ')');
  }
  return '📅 Yayın tarihi bilinmiyor · bulundu: ' + (o.scrapedAt ? rel(daysAgo(o.scrapedAt)) + ' (' + fmt(o.scrapedAt) + ')' : '-');
}

// Uygunluk skoru giris yapan kisinin kendi CV'sine gore: Kaan'inki (profil 0) dogrudan alanlarda, digerleri "p1" vb.
function myMatch(id){
  const d = matches[id]; if (!d || profile < 0) return null;
  const m = profile === 0 ? d : d['p' + profile];
  return m && typeof m.score === 'number' ? m : null;
}

function fitBadge(id){
  const m = myMatch(id); if (!m) return '';
  const cls = m.score >= 70 ? 'b-hi' : m.score >= 40 ? 'b-mid' : 'b-lo';
  return '<span class="badge ' + cls + '" title="' + m.met + '/' + m.total + ' temel şart CV\'nde var">%' + m.score + ' uygun</span>';
}

// Bu ilan icin kisinin kendi CV / on yazisi (Supabase'te gizli dosya, sureli link; sadece kendisi okur)
function docLinks(id){
  const d = docs[id]; if (!d) return '';
  const exp = d.expiresAt && d.expiresAt.toDate ? d.expiresAt.toDate() : null;
  if (exp && exp < new Date()) return '<span class="chip">Belge linkinin süresi doldu</span>';
  const a = (url, label) => url ? '<a class="btn small" href="' + esc(safeUrl(url)) + '" target="_blank" rel="noopener">' + label + '</a>' : '';
  return a(d.cv, '📄 CV') + a(d.coverLetter, '📄 Ön yazı');
}

function card(o){
  const s = statusOf(o.id), a = apps[o.id];
  const isNew = lastVisit && o.scrapedAt > lastVisit && !s;
  const m = myMatch(o.id);
  let state = '';
  if (s && a) {
    const t = a.updatedAt && a.updatedAt.toDate ? a.updatedAt.toDate() : null;
    const n = t ? Math.floor((Date.now() - t) / 864e5) : null;
    state = '<div class="state">' + STATUS[s] + (n !== null ? ' · ' + (s === 'applied' ? n + ' gündür cevap bekleniyor' : rel(n)) : '') + '</div>';
  }
  const actions = user ? (ACTIONS[tab] || []).map(k => '<button class="btn small" data-id="' + o.id + '" data-act="' + k + '">' + LABEL[k] + '</button>').join('')
    + (tab === 'new' ? '<button class="btn small" data-copy="' + o.id + '" title="Chrome\'daki Claude paneline yapıştırılacak başvuru komutunu kopyalar">🤖 Claude ile başvur</button>' : '')
    + docLinks(o.id) : '';
  return '<div class="card" id="c-' + o.id + '"><div class="top"><a class="title" href="' + esc(safeUrl(o.url)) + '" target="_blank" rel="noopener">' + esc(o.title) + '</a>'
    + ((isNew || fitBadge(o.id)) ? '<div class="badges">' + (isNew ? '<span class="badge b-new">YENİ</span>' : '') + fitBadge(o.id) + '</div>' : '') + '</div>'
    + '<div class="sub">' + esc(o.company || '-') + ' · ' + esc(o.location || 'konum yok') + '</div>'
    + '<div class="dates">' + dateLine(o) + (o.stale ? ' · ⚠️ kaynakta artık görünmüyor, kapanmış olabilir' : '') + '</div>'
    + (m && m.missing && m.missing.length ? '<div class="missing">' + m.missing.map(x => '<span class="chip">Eksik: ' + esc(x) + '</span>').join('') + '</div>' : '')
    + state + (actions ? '<div class="actions">' + actions + '</div>' : '') + '</div>';
}

function filtered(){
  const q = $('search').value.trim().toLowerCase(), company = $('company').value, sort = $('sort').value;
  const t = TABS.find(x => x.key === tab);
  let list = DATA.filter(o => (user ? t.has(statusOf(o.id), o) : !o.stale)
    && (!company || o.company === company)
    && (!q || (o.title + ' ' + o.company + ' ' + o.location).toLowerCase().includes(q)));
  const fit = o => (myMatch(o.id) || {score: -1}).score;
  const day = o => sort === 'found' ? o.scrapedAt : (o.postedDate || o.scrapedAt.slice(0, 10));
  if (sort === 'fit') list.sort((a, b) => fit(b) - fit(a) || (day(a) < day(b) ? 1 : -1));
  else if (user && tab !== 'new' && sort === 'posted') list.sort((a, b) => ((apps[b.id] || {}).updatedAt?.seconds || 0) - ((apps[a.id] || {}).updatedAt?.seconds || 0));
  else list.sort((a, b) => day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0);
  return list;
}

function renderTabs(){
  if (!user) { $('tabs').hidden = true; return; }
  $('tabs').hidden = false;
  $('tabs').innerHTML = TABS.map(t => '<button class="tab' + (t.key === tab ? ' active' : '') + '" data-tab="' + t.key + '">' + t.label
    + '<span class="n">' + DATA.filter(o => t.has(statusOf(o.id), o)).length + '</span></button>').join('');
}

function renderStats(){
  if (!user) { $('stats').hidden = true; return; }
  const vals = Object.values(apps).map(a => a.status).filter(s => APPLIED.includes(s));
  const total = vals.length, c = s => vals.filter(v => v === s).length;
  const answered = c('interview') + c('rejected') + c('offer');
  const pct = n => total ? '%' + Math.round(100 * n / total) : '—';
  $('stats').hidden = false;
  $('stats').innerHTML = [
    ['Başvurulan', total], ['Dönüş oranı', pct(answered)], ['Görüşme oranı', pct(c('interview') + c('offer'))], ['Cevap bekleyen', c('applied')],
  ].map(([k, v]) => '<div class="stat"><b>' + v + '</b><span>' + k + '</span></div>').join('');
}

function render(){
  renderTabs(); renderStats();
  const list = filtered();
  $('count').textContent = list.length + ' ilan';
  $('list').innerHTML = list.length ? list.slice(0, shown).map(card).join('') : '<div class="empty">Bu sekmede ilan yok.</div>';
  $('more').hidden = list.length <= shown;
  $('more').textContent = 'Daha fazla göster (' + (list.length - shown) + ' kaldı)';
}

function toast(text, undo){
  $('toastText').textContent = text; undoFn = undo; $('undo').hidden = !undo;
  $('toast').style.display = 'flex'; clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').style.display = 'none', 6000);
}

function ref(id){ return db.collection('trackers').doc(user.email.toLowerCase()).collection('applications').doc(id); }

async function write(id, status){
  const o = BY_ID[id];
  if (!status) return ref(id).delete();
  return ref(id).set({status, updatedAt: firebase.firestore.FieldValue.serverTimestamp(), title: o.title, company: o.company,
    history: firebase.firestore.FieldValue.arrayUnion({status, at: firebase.firestore.Timestamp.now()})}, {merge: true});
}

async function setStatus(id, status){
  const prev = statusOf(id) || null;
  const el = $('c-' + id); if (el) el.classList.add('leaving');
  try {
    await write(id, status);
    toast(status ? STATUS[status] + ' olarak işaretlendi' : "Yeni'ye geri alındı", async () => { await write(id, prev); $('toast').style.display = 'none'; });
  } catch (e) { if (el) el.classList.remove('leaving'); toast('Kaydedilemedi: ' + (e.code || e.message)); }
}

$('list').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (!b) return;
  setStatus(b.dataset.id, b.dataset.act === 'reset' ? null : b.dataset.act); });
// "Claude ile basvur": Chrome'daki Claude paneline yapistirilacak komutu kopyalar (basvuru asistani dosyasiyla birlikte)
async function copyText(text){
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
  t.remove(); return ok;
}
$('list').addEventListener('click', async e => { const b = e.target.closest('button[data-copy]'); if (!b) return;
  const o = BY_ID[b.dataset.copy];
  const text = 'Şu ilana başvur: ' + o.title + ' — ' + (o.company || '') + '\n' + o.url;
  toast(await copyText(text) ? "Kopyalandı: Chrome'daki Claude paneline yapıştır" : 'Kopyalanamadı: ' + text); });
$('tabs').addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (!b) return; tab = b.dataset.tab; shown = 60; render(); });
$('undo').addEventListener('click', () => undoFn && undoFn());
$('more').addEventListener('click', () => { shown += 60; render(); });
['search', 'company', 'sort'].forEach(id => $(id).addEventListener(id === 'search' ? 'input' : 'change', () => { shown = 60; render(); }));
[...new Set(DATA.map(o => o.company).filter(Boolean))].sort().forEach(c => { const el = document.createElement('option'); el.value = c; el.textContent = c; $('company').appendChild(el); });

function banner(html){ $('banner').innerHTML = html; $('banner').hidden = !html; }

async function onUser(u){
  user = u; apps = {}; matches = {}; docs = {}; profile = -1;
  const key = 'lastVisit:' + (u ? u.email : 'anon');
  lastVisit = store.get(key) || ''; store.set(key, new Date().toISOString());
  if (!u) {
    $('user').innerHTML = '<button class="btn primary" id="login">Giriş yap / Kaydol</button>';
    $('login').onclick = () => openAuth('signin');
    banner('İlanlar herkese açık. Başvurularını işaretleyip takip etmek için <b>giriş yap</b> (<a href="/fiyatlar">Pro</a>). CV\'ni <a href="/cv">ücretsiz kontrol et</a>.');
    $('sortFit').hidden = true; render(); return;
  }
  $('user').innerHTML = esc(u.email) + ' <button class="btn small" id="logout">Çıkış</button>';
  $('logout').onclick = () => firebase.auth().signOut();
  // E-posta/şifre ile kaydolan kullanıcı doğrulanana kadar Firestore'a erişemez (kurallar email_verified ister).
  if (window.AuthUI && AuthUI.needsVerification(u)) { AuthUI.showVerifyBanner(u); $('sortFit').hidden = true; render(); return; }
  if (window.AuthUI) AuthUI.close();
  const email = u.email.toLowerCase();
  // Erişim iki yoldan: izinli liste (allowed/{email}, uygunluk puanı ve belgeler dahil) ya da geçerli Pro aboneliği
  // (entitlements/{uid}, yalnızca başvuru takibi). Eskiden yalnızca izinli liste vardı.
  let access = false;
  try {
    const me = await db.collection('allowed').doc(email).get();
    const d = me.exists ? me.data() : {};
    profile = typeof d.profile === 'number' ? d.profile : d.owner ? 0 : -1;
    access = true;
  } catch (e) {}
  if (!access) {
    try {
      const ent = await db.collection('entitlements').doc(u.uid).get();
      const until = ent.exists && ent.data().validUntil;
      access = !!(until && until.toDate && until.toDate() > new Date());
    } catch (e) {}
  }
  if (!access) {
    banner('Başvuru takibi <a href="/fiyatlar">Pro</a> üyelikte. Pro\'ya geçtiysen birkaç saniye sonra sayfayı yenile. CV kontrolü ücretsiz: <a href="/cv">CV kontrolü</a>.');
    user = null; render(); return;
  }
  banner('');
  if (profile >= 0) {
    try {
      (await db.collection('matches').get()).forEach(d => matches[d.id] = d.data());
      $('sortFit').hidden = !Object.keys(matches).some(myMatch);
    } catch (e) {}
  }
  try { (await db.collection('trackers').doc(email).collection('documents').get()).forEach(d => docs[d.id] = d.data()); }
  catch (e) {}  // kurallar henuz yayinlanmadiysa belge linkleri gorunmez, gerisi calisir
  db.collection('trackers').doc(email).collection('applications').onSnapshot(snap => {
    apps = {}; snap.forEach(d => apps[d.id] = d.data()); render();
  }, e => toast('Durumlar okunamadı: ' + (e.code || e.message)));
  render();
}

function openAuth(mode){ if (window.AuthUI) AuthUI.open(mode); else login(); }

function login(){
  const provider = new firebase.auth.GoogleAuthProvider();
  firebase.auth().signInWithPopup(provider).catch(e => {
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') firebase.auth().signInWithRedirect(provider);
    else { const m = window.AuthUI ? AuthUI.messageFor(e.code) : 'Giriş yapılamadı: ' + (e.code || e.message); if (m) toast(m); }
  });
}

render();
fetch('/__/firebase/init.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(cfg => {
  firebase.initializeApp(cfg); db = firebase.firestore();
  const auth = firebase.auth(); auth.languageCode = 'tr';  // doğrulama ve sıfırlama e-postaları Türkçe gelsin
  if (window.AuthUI) AuthUI.init({auth, google: login, banner, refresh: () => onUser(auth.currentUser)});
  auth.onAuthStateChanged(onUser);
}).catch(() => { banner('Giriş henüz ayarlanmadı; şimdilik sadece ilan listesi görünüyor.'); });
</script>
<script src="/config.js?v=__V_CONFIG__"></script>
<script src="/cv-check.js?v=__V_CV__" defer></script>
</body></html>
"""
