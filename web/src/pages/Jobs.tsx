/*
 * İlan listesi. Düzen canlıdaki Staj Panosu'yla aynı: üstte güncelleme bilgisi, arama + şirket + sıralama,
 * sayı, kartlar, "Daha fazla göster". Veri `jobs` koleksiyonundan (yalnızca üyeler okur, Worker yazar).
 * Toplama Faz 3'te; o zamana kadar canlıda liste boş görünür, yerelde emulator'daki örnek ilanlar çıkar.
 * Kartta bağlantı yalnızca özet belgesinde `url` varsa: ilan detayı kredi düşülerek sunucudan gelecek (Faz 4).
 * Eski panodaki "Claude ile başvur" ve uygunluk rozeti korunur: artık Başvurularım sayfasına bağlı. Eskiden asistan
 * yalnızca admin'deydi; artık (2026-12-06) bütün üyelerde, düğme ve rozetler de herkese görünür. Rozetler asistanın kendi kayıtlarından
 * (users/{uid}/applications) ilan linkiyle eşleştirilir; liste açılırken AI çağrılmaz, kredi harcanmaz.
 * Eskiden başlık doğrudan ilana gidiyordu; artık kart tıklanınca altında küçük bir detay açılır (ülke, şehir,
 * ilan dili, önerilen süre…), orijinal ilan oradaki bağlantıdan açılır.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { firebase } from '../firebase';
import { useAuth } from '../auth';

type Verdict = 'fit' | 'ask' | 'no';
type ReqStatus = 'met' | 'partial' | 'missing';
interface AnalysisReq { text: string; kind: 'must' | 'nice'; status: ReqStatus }
interface Analysis { verdict: Verdict; eligibility: number; fit: number; status: string; requirements: AnalysisReq[] }
const REQ_ICON: Record<ReqStatus, string> = { met: '✓', partial: '~', missing: '✗' };

// Aynı ilan farklı yazılmış linkle gelebilir (sondaki /, #, izleme parametreleri)
export function normUrl(u: string): string {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|gh_src|ref$|source$)/i.test(k)) x.searchParams.delete(k);
    return `${x.host.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${x.search}`.toLowerCase();
  } catch { return u.trim().toLowerCase(); }
}
const VERDICT_CLASS: Record<Verdict, string> = { fit: 'b-hi', ask: 'b-mid', no: 'b-lo' };
// missing Türkçe, missingEn İngilizce (eski kayıtlarda yalnızca missing vardı ve ilan dilindeydi)
interface CvMatch { score: number; met: number; total: number; missing: string[]; missingEn?: string[] }
async function urlHash(u: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(u.trim()));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
}
const atsClass = (n: number) => (n >= 70 ? 'b-hi' : n >= 40 ? 'b-mid' : 'b-lo');

export interface JobSummary {
  id: string;
  title: string;
  company: string;
  city?: string | null;
  country?: string | null; // kaynaktaki yazım; countryCode yoksa gösterilir
  countryCode?: string | null; // ISO 3166-1 alfa-2 (GeoNames'ten); ekranda seçili dilde ad olarak gösterilir
  workMode?: 'remote' | 'hybrid' | 'onsite' | null;
  postedAt?: string | null; // YYYY-MM-DD; kaynak vermezse yok
  foundAt: string; // ISO; toplayıcının ilk gördüğü an
  deadline?: string | null;
  start?: string | null; // YYYY-MM-DD ya da serbest metin ("Mart 2027", "esnek")
  language?: string | null; // ilan metninin dili, ISO 639-1 (de, en, fr…)
  durationMonths?: number | null; // önerilen/istenen staj süresi; aralık verilmişse alt sınır
  durationMaxMonths?: number | null; // aralığın üst sınırı (ör. 3–6 ay); tek değerse yok
  // İlanın aradığı ve "tercih sebebi" saydığı nitelikler, ilan hangi dilde olursa olsun Türkçe ve İngilizce
  // (gece hattı çevirir); site dili ne ise o gösterilir. Eskiden tek liste vardı ve Almanca ilanlarda çoğu
  // çevrilmeden kalıyordu; requirements/preferred yalnızca yeniden işlenmemiş eski kayıtlarda kalır.
  requirementsTr?: string[] | null;
  requirementsEn?: string[] | null;
  preferredTr?: string[] | null;
  preferredEn?: string[] | null;
  requirements?: string[] | null;
  preferred?: string[] | null;
  source?: string | null;
  url?: string | null;
  // Aynı iş birden çok şehirde ya da kaynakta yayımlandıysa tek kayıt olur; diğerleri burada (toplayıcı birleştirir)
  cities?: string[];
  links?: { url: string; source?: string; city?: string | null }[];
  postedApprox?: boolean;
  stale?: boolean; // kaynakta uzun süredir görünmüyor: kapanmış olabilir
}

/*
 * İlan dizinini birleştirir. Toplayıcı aynı işi zaten tek kayda indirir (lib/job_index.py); burada ikinci güvence:
 * aynı kimlik ya da aynı bağlantı (izleme parametreleri atılmış) ikinci kez listelenmez. En yeni bulunan başta.
 */
export function mergeJobs(chunks: JobSummary[][]): JobSummary[] {
  const ids = new Set<string>(), urls = new Set<string>(), out: JobSummary[] = [];
  for (const j of chunks.flat()) {
    const keys = [j.url, ...(j.links ?? []).map((l) => l.url)].filter((u): u is string => !!u).map(normUrl);
    if (ids.has(j.id) || keys.some((k) => urls.has(k))) continue;
    ids.add(j.id);
    keys.forEach((k) => urls.add(k));
    out.push(j);
  }
  return out.sort((a, b) => (b.foundAt ?? '').localeCompare(a.foundAt ?? ''));
}

// Süre filtresi kovaları (ay). İlan aralık veriyorsa (3–6 ay) aralığı kovayla kesişen her kovada görünür.
const DURATIONS = { short: [1, 3], mid: [4, 5], long: [6, 99] } as const;
type DurationKey = keyof typeof DURATIONS | 'unknown' | '';
export function durationMatches(j: { durationMonths?: number | null; durationMaxMonths?: number | null }, k: DurationKey): boolean {
  if (!k) return true;
  if (!j.durationMonths) return k === 'unknown';
  if (k === 'unknown') return false;
  const [lo, hi] = DURATIONS[k];
  const max = j.durationMaxMonths && j.durationMaxMonths > j.durationMonths ? j.durationMaxMonths : j.durationMonths;
  return j.durationMonths <= hi && max >= lo;
}

const PAGE = 60;

function daysAgo(iso: string): number {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 864e5));
}

export default function Jobs() {
  const { t, i18n } = useTranslation();
  const { user, isAdmin } = useAuth();
  const [analyses, setAnalyses] = useState<Map<string, Analysis>>(new Map());
  // Eski panodaki "%X uygun": gece hattının (run.py) kurucunun CV'sine göre yazdığı matches/{url özeti}.
  // Yeni listeye taşınırken unutulmuştu; yalnızca admin okur (kurallar). Diğer üyelerde rozet analizden gelir.
  const [cvMatches, setCvMatches] = useState<Map<string, CvMatch>>(new Map());
  const [jobMatch, setJobMatch] = useState<Map<string, CvMatch>>(new Map());
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [q, setQ] = useState('');
  const [company, setCompany] = useState('');
  const [country, setCountry] = useState('');
  const [lang, setLang] = useState('');
  const [dur, setDur] = useState<DurationKey>('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = [company, country, lang, dur].filter(Boolean).length;
  const clearFilters = () => { setCompany(''); setCountry(''); setLang(''); setDur(''); };
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<'posted' | 'found' | 'fit'>('posted');
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    let alive = true;
    firebase()
      // Eskiden her ilan ayrı belgeydi (liste başına binlerce okuma); artık gece yazılan dizin: meta + birkaç parça
      .then(async ({ db }) => {
        const meta = await getDoc(doc(db, 'jobIndex', 'meta'));
        const n = meta.exists() ? Number(meta.get('chunks') ?? 0) : 0;
        const parts = await Promise.all(Array.from({ length: n }, (_, i) => getDoc(doc(db, 'jobIndex', `c${i}`))));
        return mergeJobs(parts.map((p) => (p.exists() ? (p.get('items') as JobSummary[]) : [])));
      })
      .then((list) => { if (alive) setJobs(list); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    firebase()
      .then(({ db }) => getDocs(collection(db, 'users', user.uid, 'applications')))
      .then((snap) => {
        if (!alive) return;
        const m = new Map<string, Analysis>();
        for (const d of snap.docs) {
          const a = d.data();
          if (!a.url || !a.eligibility) continue;
          // Genel uyum (uygunluk + CV) varsa o; eski analizlerde yalnızca CV uyumu vardı
          m.set(normUrl(a.url), {
            verdict: a.eligibility.verdict, eligibility: a.eligibility.score, fit: a.overall ?? a.ats?.score ?? 0, status: a.status,
            requirements: Array.isArray(a.ats?.requirements) ? a.ats.requirements : [],
          });
        }
        setAnalyses(m);
      })
      .catch(() => {}); // rozetler olmadan da liste çalışır
    return () => { alive = false; };
  }, [user]);

  useEffect(() => {
    if (!user || !isAdmin) return;
    let alive = true;
    // Önce tek belgelik özet (matches/_index): eskiden her açılışta bütün koleksiyon (~1300 okuma) okunuyordu ve
    // günlük okuma kotası doldu. Özet henüz yazılmamışsa koleksiyona düşülür.
    firebase()
      .then(async ({ db }) => {
        const idx = await getDoc(doc(db, 'matches', '_index'));
        if (idx.exists()) return Object.entries((idx.data().items ?? {}) as Record<string, Record<string, unknown>>);
        const snap = await getDocs(collection(db, 'matches'));
        return snap.docs.map((d) => [d.id, d.data()] as [string, Record<string, unknown>]);
      })
      .then((rows) => {
        if (!alive) return;
        const m = new Map<string, CvMatch>();
        const arr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : undefined);
        for (const [id, x] of rows) {
          if (typeof x.score === 'number') {
            m.set(id, { score: x.score, met: Number(x.met ?? 0), total: Number(x.total ?? 0), missing: arr(x.missing) ?? [], missingEn: arr(x.missingEn) });
          }
        }
        setCvMatches(m);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [user, isAdmin]);

  // İlan → puan: belge kimliği ilan adresinin SHA-256 özetinin ilk 24 hanesi (lib/store.py url_hash)
  useEffect(() => {
    if (!jobs || cvMatches.size === 0) return;
    let alive = true;
    void (async () => {
      const out = new Map<string, CvMatch>();
      for (const j of jobs) {
        for (const u of [j.url, ...(j.links ?? []).map((l) => l.url)]) {
          if (!u) continue;
          const m = cvMatches.get(await urlHash(u));
          if (m) { out.set(j.id, m); break; }
        }
      }
      if (alive) setJobMatch(out);
    })();
    return () => { alive = false; };
  }, [jobs, cvMatches]);

  const companies = useMemo(
    () => [...new Set((jobs ?? []).map((j) => j.company).filter(Boolean))].sort((a, b) => a.localeCompare(b, i18n.language)),
    [jobs, i18n.language],
  );

  const [langName, regionName] = useMemo(() => {
    const make = (type: 'language' | 'region') => {
      let dn: Intl.DisplayNames | null = null;
      try { dn = new Intl.DisplayNames([i18n.language], { type }); } catch { /* eski tarayıcı: kodu göster */ }
      return (code: string) => { try { return dn?.of(code) ?? code; } catch { return code; } };
    };
    return [make('language'), make('region')];
  }, [i18n.language]);
  // Filtre ve ekran aynı anahtarı kullanır: kod varsa kod, yoksa kaynaktaki ad
  const countryKey = (j: JobSummary) => j.countryCode?.toUpperCase() || j.country || '';
  const countryName = (key: string) => (/^[A-Z]{2}$/.test(key) ? regionName(key) : key);
  const countries = useMemo(
    () => [...new Set((jobs ?? []).map(countryKey).filter(Boolean))]
      .map((k) => ({ key: k, name: countryName(k) }))
      .sort((a, b) => a.name.localeCompare(b.name, i18n.language)),
    [jobs, i18n.language],
  );
  const duration = (j: JobSummary) => {
    if (!j.durationMonths) return t('jobs.detail.unknown');
    return j.durationMaxMonths && j.durationMaxMonths > j.durationMonths
      ? t('jobs.detail.monthsRange', { min: j.durationMonths, max: j.durationMaxMonths })
      : t('jobs.detail.months', { count: j.durationMonths });
  };

  const languages = useMemo(
    () => [...new Set((jobs ?? []).map((j) => j.language?.toLowerCase()).filter((l): l is string => !!l))]
      .map((code) => ({ code, name: langName(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, i18n.language)),
    [jobs, i18n.language, langName],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase(i18n.language);
    const list = (jobs ?? []).filter((j) =>
      (!company || j.company === company)
      && (!country || countryKey(j) === country)
      && (!lang || j.language?.toLowerCase() === lang)
      && durationMatches(j, dur)
      && (!needle || [j.title, j.company, j.city, j.country, countryName(countryKey(j))].some((v) => v?.toLocaleLowerCase(i18n.language).includes(needle))));
    // Yayın tarihi olmayanlar "en yeni yayın"da sona düşer (eski panodaki gibi)
    const key = (j: JobSummary) => (sort === 'posted' ? j.postedAt ?? '' : j.foundAt);
    if (sort === 'fit') {
      const fit = (j: JobSummary) => jobMatch.get(j.id)?.score ?? -1;
      return list.sort((a, b) => fit(b) - fit(a) || (b.postedAt ?? '').localeCompare(a.postedAt ?? ''));
    }
    return list.sort((a, b) => key(b).localeCompare(key(a)));
  }, [jobs, q, company, country, lang, dur, sort, jobMatch, i18n.language]);

  useEffect(() => { setShown(PAGE); }, [q, company, country, lang, dur, sort]);

  const fmt = (iso: string) =>
    new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const rel = (iso: string) => {
    const n = daysAgo(iso);
    return n === 0 ? t('jobs.today') : n === 1 ? t('jobs.yesterday') : t('jobs.daysAgo', { count: n });
  };
  const lastFound = jobs?.reduce((m, j) => (j.foundAt > m ? j.foundAt : m), '');

  return (
    <section>
      <h1 className="sr-only">{t('pages.jobs')}</h1>
      <div className="meta">
        {lastFound ? `${t('jobs.updated', { date: new Date(lastFound).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }) })} · ` : ''}
        {jobs ? `${t('jobs.total', { count: jobs.length })} · ` : ''}
        {t('jobs.about')}
      </div>

      {error && <p className="note error">{t('jobs.loadError')}</p>}

      {/* Eskiden her filtre ayrı bir açılır menüydü; artık hepsi tek "Filtreler" kutusunda (kullanıcı isteği) */}
      <div className="controls">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('jobs.search')} aria-label={t('jobs.search')} />
        <button type="button" className={`ghost filter-toggle${activeFilters ? ' on' : ''}`} aria-expanded={filtersOpen}
          aria-controls="job-filters" onClick={() => setFiltersOpen((o) => !o)}>
          {t('jobs.filters')}{activeFilters ? ` (${activeFilters})` : ''}
        </button>
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label={t('jobs.sortLabel')}>
          <option value="posted">{t('jobs.sortPosted')}</option>
          <option value="found">{t('jobs.sortFound')}</option>
          {jobMatch.size > 0 && <option value="fit">{t('jobs.sortFit')}</option>}
        </select>
      </div>
      {filtersOpen && (
        <div className="filter-box" id="job-filters">
          <label>{t('jobs.filter.country')}
            <select value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">{t('jobs.allCountries')}</option>
              {countries.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </label>
          <label>{t('jobs.filter.language')}
            <select value={lang} onChange={(e) => setLang(e.target.value)}>
              <option value="">{t('jobs.allLanguages')}</option>
              {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </label>
          <label>{t('jobs.filter.duration')}
            <select value={dur} onChange={(e) => setDur(e.target.value as DurationKey)}>
              <option value="">{t('jobs.anyDuration')}</option>
              {(['short', 'mid', 'long', 'unknown'] as const).map((k) => <option key={k} value={k}>{t(`jobs.durations.${k}`)}</option>)}
            </select>
          </label>
          <label>{t('jobs.filter.company')}
            <select value={company} onChange={(e) => setCompany(e.target.value)}>
              <option value="">{t('jobs.allCompanies')}</option>
              {companies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <div className="filter-foot">
            <button type="button" className="ghost small" disabled={!activeFilters} onClick={clearFilters}>{t('jobs.clearFilters')}</button>
          </div>
        </div>
      )}

      {jobs === null && !error && <div className="empty">{t('jobs.loading')}</div>}
      {jobs && <div className="count">{t('jobs.total', { count: filtered.length })}</div>}
      {jobs && jobs.length === 0 && <div className="empty">{t('jobs.none')}</div>}
      {jobs && jobs.length > 0 && filtered.length === 0 && <div className="empty">{t('jobs.noMatch')}</div>}

      {filtered.slice(0, shown).map((j) => {
        const cname = countryKey(j) ? countryName(countryKey(j)) : '';
        const more = (j.cities?.length ?? 0) > 1 ? ` +${j.cities!.length - 1}` : '';
        const place = [j.city ? j.city + more : null, cname].filter(Boolean).join(', ') || t('jobs.noLocation');
        const a = [j.url, ...(j.links ?? []).map((l) => l.url)].filter((u): u is string => !!u)
          .map((u) => analyses.get(normUrl(u))).find(Boolean);
        const cm = a ? undefined : jobMatch.get(j.id);
        const isOpen = open === j.id;
        const toggle = () => setOpen(isOpen ? null : j.id);
        return (
          // Kartın boş yerine tıklamak da açar; içindeki bağlantı ve düğmeler kendi işini yapar
          <article className={`job clickable${isOpen ? ' open' : ''}`} key={j.id}
            onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) toggle(); }}>
            <div className="job-top">
              <button type="button" className="job-title" aria-expanded={isOpen} aria-controls={`d-${j.id}`} onClick={toggle}>
                {j.title}
              </button>
              {a && (
                <div className="job-badges">
                  <span className={`badge ${VERDICT_CLASS[a.verdict]}`} title={t('jobs.eligibilityHint')}>
                    {t(`assistant.verdict.${a.verdict}`)} · {a.eligibility}
                  </span>
                  <span className={`badge ${atsClass(a.fit)}`} title={t('assistant.overallHint')}>%{a.fit} {t('jobs.fit')}</span>
                </div>
              )}
              {cm && (
                <div className="job-badges">
                  <span className={`badge ${atsClass(cm.score)}`} title={t('jobs.cvFitHint', { met: cm.met, total: cm.total })}>%{cm.score} {t('jobs.fit')}</span>
                </div>
              )}
            </div>
            <div className="job-sub">{j.company || '-'} · {place}</div>
            <div className="job-dates">
              {j.postedAt
                ? t('jobs.posted', { when: `${rel(j.postedAt)} (${fmt(j.postedAt)})` })
                : t('jobs.postedUnknown', { when: `${rel(j.foundAt)} (${fmt(j.foundAt)})` })}
              {j.deadline ? ` · ${t('jobs.deadline', { date: fmt(j.deadline) })}` : ''}
            </div>
            {(j.workMode || j.source || j.stale) && (
              <div className="chips">
                {j.stale && <span className="chip warn" title={t('jobs.staleHint')}>{t('jobs.stale')}</span>}
                {j.workMode && <span className="chip">{t(`jobs.mode.${j.workMode}`)}</span>}
                {j.source && <span className="chip">{j.source}</span>}
              </div>
            )}
            {/* Eski panodaki "Eksik: …" etiketleri, site dilinde: gece hattı şartı en fazla 40 karakter saklar,
                kesilmişse … eklenir */}
            {cm && cm.missing.length > 0 && (
              <div className="chips">
                {(i18n.language.startsWith('en') && cm.missingEn?.length ? cm.missingEn : cm.missing).map((m) => (
                  <span key={m} className="chip missing">{t('jobs.missingReq', { text: m.length >= 40 ? `${m}…` : m })}</span>
                ))}
              </div>
            )}
            {isOpen && (
              <dl className="job-detail" id={`d-${j.id}`}>
                <dt>{t('jobs.detail.country')}</dt><dd>{cname || t('jobs.detail.unknown')}</dd>
                <dt>{t('jobs.detail.city')}</dt><dd>{j.city || (j.workMode === 'remote' ? t('jobs.mode.remote') : t('jobs.detail.unknown'))}</dd>
                <dt>{t('jobs.detail.language')}</dt><dd>{j.language ? langName(j.language) : t('jobs.detail.unknown')}</dd>
                <dt>{t('jobs.detail.duration')}</dt><dd>{duration(j)}</dd>
                {j.workMode && <><dt>{t('jobs.detail.mode')}</dt><dd>{t(`jobs.mode.${j.workMode}`)}</dd></>}
                {j.start && <><dt>{t('jobs.detail.start')}</dt><dd>{/^\d{4}-\d{2}-\d{2}$/.test(j.start) ? fmt(j.start) : j.start}</dd></>}
                {j.deadline && <><dt>{t('jobs.detail.deadline')}</dt><dd>{fmt(j.deadline)}</dd></>}
                {(j.cities?.length ?? 0) > 1 && <><dt>{t('jobs.detail.cities')}</dt><dd>{j.cities!.join(', ')}</dd></>}
                {(j.links?.length ?? 0) > 1
                  ? <><dt>{t('jobs.detail.links')}</dt><dd>{j.links!.map((l, i) => (
                    <div key={i}><a href={l.url} target="_blank" rel="noopener noreferrer">{l.source || t('jobs.detail.openAd')}{l.city ? ` · ${l.city}` : ''} ↗</a></div>
                  ))}</dd></>
                  : j.url && <><dt /><dd><a href={j.url} target="_blank" rel="noopener noreferrer">{t('jobs.detail.openAd')} ↗</a></dd></>}
              </dl>
            )}
            {isOpen && <Qualifications job={j} analysis={a} />}
            {a && <div className="job-state">{t(`assistant.statuses.${a.status}`, { defaultValue: a.status })}</div>}
            {j.url && (
              <div className="job-actions">
                {a
                  ? <Link className="ghost small" to="/basvurularim">{t('jobs.openInAssistant')}</Link>
                  : <Link className="ghost small" to={`/basvurularim?url=${encodeURIComponent(j.url)}`} title={t('jobs.applyHint')}>{t('jobs.applyWithClaude')}</Link>}
              </div>
            )}
          </article>
        );
      })}

      {filtered.length > shown && (
        <button type="button" className="ghost more" onClick={() => setShown((s) => s + PAGE)}>{t('jobs.more')}</button>
      )}
    </section>
  );
}

/**
 * Aranan nitelikler ve tercih sebepleri. Asistanda analiz edilmiş ilanda CV'deki karşılığıyla (✓ var, ~ kısmen,
 * ✗ yok) gösterilir; analiz yoksa ilan özetindeki, site dilindeki listeler. İkisi de yoksa bölüm hiç çıkmaz.
 */
function Qualifications({ job, analysis }: { job: JobSummary; analysis?: Analysis }) {
  const { t, i18n } = useTranslation();
  const en = i18n.language.startsWith('en');
  const pick = (tr?: string[] | null, eng?: string[] | null, old?: string[] | null) =>
    ((en ? eng : tr)?.length ? (en ? eng : tr) : old) ?? [];
  const fromAnalysis = analysis && analysis.requirements.length > 0;
  const must = fromAnalysis ? analysis.requirements.filter((r) => r.kind === 'must')
    : pick(job.requirementsTr, job.requirementsEn, job.requirements).map((text) => ({ text }));
  const nice = fromAnalysis ? analysis.requirements.filter((r) => r.kind === 'nice')
    : pick(job.preferredTr, job.preferredEn, job.preferred).map((text) => ({ text }));
  if (!must.length && !nice.length) return null;
  const list = (items: { text: string; status?: ReqStatus }[]) => (
    <ul className="quals">
      {items.map((r, i) => (
        <li key={i} className={r.status ? `req ${r.status}` : undefined}>
          {r.status && <strong title={t(`jobs.qual.${r.status}`)}>{REQ_ICON[r.status]} </strong>}{r.text}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="job-quals">
      {must.length > 0 && <div><h4>{t('jobs.qual.required')}</h4>{list(must)}</div>}
      {nice.length > 0 && <div><h4>{t('jobs.qual.preferred')}</h4>{list(nice)}</div>}
      {fromAnalysis && <p className="muted small">{t('jobs.qual.legend')}</p>}
    </div>
  );
}
