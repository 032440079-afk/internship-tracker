// Yalnızca emulator: bir admin hesabı ve bir deneme davet kodu açar. Kökten: node worker/scripts/seed-emulator.mjs
import { db, user } from '../test/harness.mjs';

const email = 'kurucu@ogr.uludag.edu.tr';
const u = await user(email, { admin: true }).catch(() => null);
const seed = db.batch();
seed.set('invites/DENEME26', {
  ownerUid: null, createdBy: u?.uid ?? null, usesLeft: 50, used: 0, allowNonSchool: false, disabled: false, note: 'emulator',
  expiresAt: null, createdAt: new Date(),
});

// Örnek ilanlar: yerelde /ilanlar boş kalmasın diye. Yalnızca emulator'a yazılır; gerçek veri Faz 3'te gelir.
const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
const SAMPLE = [
  // başlık, şirket, şehir, ülke, çalışma şekli, yayın (gün önce), bulunma (gün önce), kaynak, ilan dili, süre (ay), üst sınır
  ['Supply Chain Intern (m/f/d)', 'Örnek Lojistik GmbH', 'Hamburg', 'Germany', 'onsite', 0, 0, 'Greenhouse', 'en', 6, null],
  ['Praktikum Produktionsplanung', 'Örnek Otomotiv AG', 'Stuttgart', 'Germany', 'onsite', 1, 1, 'SuccessFactors', 'de', 3, 6],
  ['Data Analytics Internship', 'Sample Analytics BV', 'Amsterdam', 'Netherlands', 'hybrid', 2, 1, 'Lever', 'en', 5, null],
  ['Industrial Engineering Intern', 'Sample Manufacturing', 'Eindhoven', 'Netherlands', 'onsite', null, 3, 'Workday', 'en', null, null],
  ['Operations Excellence Stage', 'Exemple Industrie SAS', 'Lyon', 'France', 'hybrid', 5, 4, 'Ashby', 'fr', 4, 6],
  ['Stajyer – Üretim Mühendisliği', 'Örnek Makine A.Ş.', 'Bursa', 'Türkiye', 'onsite', 6, 6, 'Kariyer sitesi', 'tr', 2, null],
  ['Remote Product Operations Intern', 'Sample SaaS Ltd', null, 'Ireland', 'remote', 9, 8, 'Workable', 'en', 3, null],
  ['Tirocinio Qualità', 'Esempio Meccanica S.p.A.', 'Torino', 'Italy', 'onsite', 31, 12, 'Personio', 'it', 6, null],
];
const QUALS = [
  [['Endüstri mühendisliği, işletme ya da lojistik öğrencisi', 'İyi derecede İngilizce', 'Excel ile veri analizi'], ['SAP deneyimi', 'Almanca bilgisi']],
  [['Üretim planlama ya da süreç iyileştirme ilgisi', 'Akıcı Almanca', 'En az 3 ay staj yapabilmek'], ['Yalın üretim (Lean) bilgisi']],
  [['SQL ve Python ile veri analizi', 'İngilizce iletişim becerisi'], ['Power BI ya da Tableau', 'İstatistik dersi almış olmak']],
  [['Kalite yönetimi temel bilgisi', 'İtalyanca ya da İngilizce'], []],
];
const COUNTRY_CODE = { Germany: 'DE', Netherlands: 'NL', France: 'FR', 'Türkiye': 'TR', Ireland: 'IE', Italy: 'IT' };
// Yeni liste ilanları jobIndex'ten okur (gece lib/job_index.py yazar); örnekler de oraya, tek parça hâlinde
const items = [];
SAMPLE.forEach(([title, company, city, country, workMode, posted, found, source, language, durationMonths, durationMaxMonths], i) => {
  items.push({
    id: `ornek-${i + 1}`, title, company, city, country, countryCode: COUNTRY_CODE[country], workMode, source, language, durationMonths, durationMaxMonths,
    start: i % 2 === 0 ? new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10) : null,
    postedAt: posted === null ? null : day(posted).slice(0, 10), foundAt: day(found),
    deadline: i % 3 === 0 ? new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10) : null,
    url: `https://example.com/ornek-ilan-${i + 1}`,
    // Toplayıcı ilan dilinden bağımsız Türkçe yazar (Almanca, İtalyanca örnekler de Türkçe)
    requirements: QUALS[i % QUALS.length][0], preferred: QUALS[i % QUALS.length][1],
    // Birleştirilmiş ilan örneği (aynı iş iki şehirde, iki kaynakta) ve kaynakta uzun süredir görünmeyen ilan
    ...(i === 0 ? { cities: ['Hamburg', 'Bremen'], links: [
      { url: 'https://example.com/ornek-ilan-1', source: 'Greenhouse', city: 'Hamburg' },
      { url: 'https://example.com/ornek-ilan-1-bremen', source: 'Arbeitsagentur', city: 'Bremen' }] } : {}),
    stale: i === 7,
  });
});
seed.set('jobIndex/c0', { items, generatedAt: new Date().toISOString() });
seed.set('jobIndex/meta', { chunks: 1, total: items.length, generatedAt: new Date().toISOString() });
// Asistan rozetlerini görmek için iki örnek analiz (admin'in kendi kayıtları)
if (u) {
  const app = (n, verdict, score, ats, status) => seed.set(`users/${u.uid}/applications/ornek-${n}`, {
    owner: u.uid, hostType: 'company', url: `https://example.com/ornek-ilan-${n}`, status, contact: '', draft: null, gmail: null,
    // Gerçek kayıtlardaki gibi tam ilan bilgisi: kriterler değişince yeniden puanlama bunu kullanır
    job: {
      title: SAMPLE[n - 1][0], company: SAMPLE[n - 1][1], city: SAMPLE[n - 1][2], country: COUNTRY_CODE[SAMPLE[n - 1][3]],
      isInternship: true, startDate: n === 1 ? '2027-07-01' : null, endDate: n === 1 ? '2027-09-30' : null, durationMonths: SAMPLE[n - 1][9],
      paid: n === 1 ? true : null, salaryText: n === 1 ? '€1.100/ay' : null, englishLevel: 'B2', otherLanguages: [],
      languages: [{ code: 'en', level: 'B2', required: true }, { code: 'de', level: 'B1', required: n === 3 }],
      digital: n === 3, workPermitRequired: false, localEnrollmentRequired: false, degreeLevels: [], studentStatus: 'enrolled',
      fields: n === 1 ? ['industrial engineering', 'logistics'] : ['computer science'], excludedHost: false,
      applicationDeadline: null, contactEmail: null,
    },
    eligibility: { verdict, score, erasmusBonus: 0, version: 2, reasons: [
      { code: 'country', check: 'pass', text: `${SAMPLE[n - 1][3]} Erasmus+ ülkesi`, weight: 0 },
      { code: 'dates', check: verdict === 'fit' ? 'pass' : 'warn', text: verdict === 'fit' ? 'Tarihlerinle 91 gün çakışıyor' : 'Tarih yazmıyor — 2027-07-01 – 2027-09-29 için sor', weight: verdict === 'fit' ? 0 : 8 },
      { code: 'visa', check: 'info', text: 'Vize gerekiyor: başlangıçtan en az 60 gün önce başvur', weight: 0 },
    ] },
    ats: { score: ats, strengths: [], gaps: [], missingKeywords: [], summary: 'Örnek analiz (emulator).', requirements: [
      { text: 'Excel ile veri analizi', kind: 'must', status: 'met', evidence: 'Excel pivot ve makrolar' },
      { text: 'SAP deneyimi', kind: 'must', status: 'missing', evidence: null },
      { text: 'Almanca', kind: 'nice', status: 'partial', evidence: 'A2 seviye' },
    ] },
    overall: Math.round(0.4 * score + 0.6 * ats),
    createdAt: new Date(), updatedAt: new Date(),
  });
  app(1, 'fit', 82, 74, 'drafted');
  app(3, 'ask', 55, 48, 'analyzed');
}
await seed.commit();
console.log(`admin: ${email} · davet kodu: DENEME26`);
