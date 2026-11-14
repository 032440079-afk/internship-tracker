// Çalıştır: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const { analyze, detectLanguage, dateFamilies } = require('../site/cv-check.js');

const GOOD = `Ad Soyad
ad.soyad@example.com +90 555 123 45 67 Bursa, Türkiye
Education
Bursa Uludağ University, Industrial Engineering 09/2022 – 06/2026
Experience
Supply Chain Intern, Example GmbH 07/2025 – 09/2025
- Analysed inventory data with Excel and SQL for the logistics team and reduced picking time
- Built dashboards and presented results to the supply chain management team of the plant
Skills
Python, SQL, Excel, SAP, Lean Management, Power BI, process optimisation and data analysis
Languages
English C1, German B1, Turkish native speaker with experience working in international teams`;

const ids = (r, sev) => r.checks.filter(c => c.sev === sev).map(c => c.id);

test('temiz CV yüksek skor alır', () => {
  const r = analyze({ text: GOOD, format: 'pdf', pages: 1, fileName: 'Ad_Soyad_CV.pdf', fileSize: 80000 });
  assert.ok(r.score >= 85, 'skor ' + r.score + ' ' + JSON.stringify(ids(r, 'warn')));
  assert.strictEqual(r.level, 'good');
  assert.strictEqual(r.info.lang, 'en');
});

test('metin yoksa kritik hata ve düşük skor', () => {
  const r = analyze({ text: '   \n ', format: 'pdf', pages: 1 });
  assert.deepStrictEqual(ids(r, 'crit'), ['text']);
  assert.ok(r.score <= 20);
  assert.strictEqual(r.level, 'risk');
});

test('e-posta yalnızca üst bilgideyse kritik', () => {
  const text = GOOD.replace('ad.soyad@example.com', '');
  const r = analyze({ text, format: 'docx', docx: { tables: 0, textboxes: 0, images: 0, columns: 1, headerText: 'x@y.com' } });
  assert.ok(ids(r, 'crit').includes('contact'));
});

test('e-posta ve telefon yoksa uyarı', () => {
  const text = GOOD.replace('ad.soyad@example.com +90 555 123 45 67', '');
  const r = analyze({ text, format: 'pdf', pages: 1 });
  assert.ok(ids(r, 'warn').includes('contact'));
});

test('bölüm başlıkları (Almanca/Türkçe) tanınır, yoksa uyarı', () => {
  const tr = GOOD.replace('Education', 'Eğitim').replace('Experience', 'Deneyim').replace('Skills', 'Beceriler');
  assert.ok(!ids(analyze({ text: tr, format: 'pdf', pages: 1 }), 'warn').includes('sections'));
  const de = GOOD.replace('Education', 'Ausbildung').replace('Experience', 'Berufserfahrung').replace('Skills', 'Kenntnisse');
  assert.ok(!ids(analyze({ text: de, format: 'pdf', pages: 1 }), 'warn').includes('sections'));
  const none = GOOD.replace(/^(Education|Experience|Skills|Languages)$/gm, 'Hakkımda');
  assert.ok(ids(analyze({ text: none, format: 'pdf', pages: 1 }), 'warn').includes('sections'));
});

test('çok sütun (pdf) ve metin kutusu (docx) işaretlenir', () => {
  assert.ok(ids(analyze({ text: GOOD, format: 'pdf', pages: 1, multiColumn: true }), 'warn').includes('layout'));
  const box = analyze({ text: GOOD, format: 'docx', docx: { tables: 0, textboxes: 2, images: 0, columns: 1, headerText: '' } });
  assert.ok(ids(box, 'crit').includes('layout'));
  const tbl = analyze({ text: GOOD, format: 'docx', docx: { tables: 1, textboxes: 0, images: 0, columns: 1, headerText: '' } });
  assert.ok(ids(tbl, 'warn').includes('layout'));
});

test('tarih biçimleri', () => {
  assert.deepStrictEqual(dateFamilies('07/2025 – 09/2025'), ['AA/YYYY']);
  assert.ok(dateFamilies('Jan 2024 und 03.2023 und 2020-2022').length >= 3);
  assert.deepStrictEqual(dateFamilies('hiç tarih yok'), []);
  const none = analyze({ text: GOOD.replace(/\d{2}\/\d{4}/g, 'x'), format: 'pdf', pages: 1 });
  assert.ok(ids(none, 'warn').includes('dates'));
});

test('ikon, puan göstergesi, ligatür ve ayrık harf', () => {
  const sym = analyze({ text: GOOD + '\n 5551234 ☎️', format: 'pdf', pages: 1 });
  assert.ok(ids(sym, 'warn').includes('symbols'));
  assert.ok(ids(analyze({ text: GOOD + '\nPython ●●●●○', format: 'pdf', pages: 1 }), 'warn').includes('rating'));
  assert.ok(ids(analyze({ text: GOOD + '\nWorkﬂow', format: 'pdf', pages: 1 }), 'warn').includes('ligature'));
  assert.ok(ids(analyze({ text: GOOD + '\nP y t h o n   S Q L', format: 'pdf', pages: 1 }), 'warn').includes('spaced'));
});

test('uzunluk, dosya adı ve boyut', () => {
  assert.ok(ids(analyze({ text: GOOD, format: 'pdf', pages: 3 }), 'warn').includes('length'));
  assert.ok(ids(analyze({ text: GOOD, format: 'pdf', pages: 1, fileName: 'Kaan Doğru CV.pdf' }), 'info').includes('filename'));
  assert.ok(ids(analyze({ text: GOOD, format: 'pdf', pages: 1, fileSize: 3 * 1048576 }), 'warn').includes('size'));
});

test('dil tespiti', () => {
  assert.strictEqual(detectLanguage('Universität und Erfahrung mit der Ausbildung für die Logistik'), 'de');
  assert.strictEqual(detectLanguage('Bursa Uludağ Üniversitesi ve eğitim ile deneyim için bir bu'), 'tr');
  assert.strictEqual(detectLanguage('xyz'), null);
});

test('skor 0–100 aralığında kalır', () => {
  const worst = analyze({ text: 'a'.repeat(200), format: 'docx', pages: 5, fileSize: 9e6,
    docx: { tables: 3, textboxes: 3, images: 4, columns: 2, headerText: '' } });
  assert.ok(worst.score >= 0 && worst.score <= 100);
});

// ---- Otomatik düzeltici ----
const { normalizeText, normalizeDates, parseCV, guardAI, findPhone } = require('../site/cv-check.js');

test('tarih aralığı telefon sanılmaz', () => {
  assert.strictEqual(findPhone('Example GmbH 07/2025 - 09/2025'), null);
  assert.ok(findPhone('Tel: +90 555 123 45 67'));
  const r = analyze({ text: GOOD.replace('+90 555 123 45 67', ''), format: 'pdf', pages: 1 });
  assert.ok(ids(r, 'warn').includes('contact'));
});

test('tarihler tek biçime (AA/YYYY) çevrilir, yıl aralığına dokunulmaz', () => {
  assert.strictEqual(normalizeDates('Jan 2024 – Mär 2025'), '01/2024 – 03/2025');
  assert.strictEqual(normalizeDates('03.2023'), '03/2023');
  assert.strictEqual(normalizeDates('2023-03'), '03/2023');
  assert.strictEqual(normalizeDates('15.03.2023'), '03/2023');
  assert.strictEqual(normalizeDates('2020-2022'), '2020-2022');
  assert.strictEqual(normalizeDates('Ocak 2024'), '01/2024');
});

test('normalizeText: ligatür, ikon, puan, ayrık harf düzelir', () => {
  const t = normalizeText('Workﬂow  5551234\nPython ●●●●○\nP y t h o n   S Q L\nEducation');
  assert.ok(t.includes('Workflow'));
  assert.ok(!/[-●○]/.test(t));
  assert.ok(t.includes('Python'));
  assert.ok(!/P y t h o n/.test(t));
});

test('normalizeText: başlıklar CV diline göre standartlaşır, iletişim üste taşınır', () => {
  const t = normalizeText('Ad Soyad\nBursa Üniversitesi ve eğitim ile deneyim için bir bu\nDeneyim\nStaj\nEĞİTİM\nİTÜ\nSkills', 'x@y.com +90 555 123 45 67');
  assert.ok(/^Eğitim$/m.test(t) && /^Beceriler$/m.test(t) && /^Deneyim$/m.test(t));
  assert.ok(t.split('\n').slice(0, 3).join(' ').includes('x@y.com'));
});

test('parseCV bölümleri ayırır', () => {
  const p = parseCV('Ad Soyad\na@b.com\nExperience\n- Staj\nEducation\nBursa');
  assert.deepStrictEqual(p.header, ['Ad Soyad', 'a@b.com']);
  assert.deepStrictEqual(p.sections.map(s => s.key), ['experience', 'education']);
});

test('guardAI: uydurma sayı, kısaltma ve çok yeni kelime reddedilir', () => {
  const orig = GOOD;
  assert.ok(guardAI(orig, normalizeText(orig)).ok);
  assert.ok(!guardAI(orig, normalizeText(orig) + '\n- Increased efficiency by 45% at NASA').ok);
  assert.ok(!guardAI(orig, normalizeText(orig).replace('Excel', 'Excel and AWS')).ok);
  assert.ok(!guardAI(orig, 'kısa').ok);
  const padded = normalizeText(orig) + ' wonderful outstanding exceptional remarkable phenomenal brilliant superb magnificent spectacular marvellous';
  assert.ok(!guardAI(orig, padded).ok);
});

test('iletişim satırı: ilk satır başlıksa en üste, değilse addan sonra', () => {
  assert.strictEqual(normalizeText('Skills\nPython', 'a@b.com +90 555 123 45 67').split('\n')[0], 'a@b.com | +90 555 123 45 67');
  assert.strictEqual(normalizeText('Ad Soyad\nSkills\nPython', 'a@b.com +90 555 123 45 67').split('\n')[1], 'a@b.com | +90 555 123 45 67');
});
