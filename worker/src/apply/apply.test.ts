import { describe, expect, test } from 'vitest';
import { evaluate, MY_CRITERIA, overallFit, requirementScore, withDefaults, type JobFacts } from './criteria.js';
import { buildMime } from './google.js';
import { htmlToText } from './page.js';
import { acceptanceLetter } from './prompts.js';

const base: JobFacts = {
  title: 'Supply Chain Intern', company: 'Acme', country: 'NL', city: 'Amsterdam', isInternship: true,
  startDate: '2027-07-01', endDate: '2027-09-30', durationMonths: 3, paid: true, salaryText: '€1,200/month',
  englishLevel: 'C1', otherLanguages: [], digital: false, workPermitRequired: false, localEnrollmentRequired: false,
  applicationDeadline: null, contactEmail: null,
};
const today = new Date(Date.UTC(2026, 10, 26));

describe('Erasmus uygunluğu', () => {
  test('her şey uyuyorsa uygun ve 100', () => {
    const r = evaluate(base, MY_CRITERIA, today);
    expect(r.verdict).toBe('fit');
    expect(r.score).toBe(100);
  });
  test('Türkiye ve Erasmus dışı ülke uygun değil; İngiltere/İsviçre "sor"', () => {
    expect(evaluate({ ...base, country: 'TR' }, MY_CRITERIA, today).verdict).toBe('no');
    expect(evaluate({ ...base, country: 'US' }, MY_CRITERIA, today).verdict).toBe('no');
    expect(evaluate({ ...base, country: 'GB' }, MY_CRITERIA, today).verdict).toBe('ask');
    expect(evaluate({ ...base, country: 'ch' }, MY_CRITERIA, today).verdict).toBe('ask');
  });
  test('60 günden kısa staj uygun değil; 6 aylık staj "sor"', () => {
    expect(evaluate({ ...base, durationMonths: 1.5, endDate: null, startDate: null }, MY_CRITERIA, today).verdict).toBe('no');
    const six = evaluate({ ...base, durationMonths: 6, startDate: '2027-02-01', endDate: '2027-07-31' }, MY_CRITERIA, today);
    expect(six.verdict).toBe('ask');
    expect(six.reasons.find((r) => r.code === 'dates')!.text).toContain('31 gün');
  });
  test('yerel kayıt şartı ve geçmiş son başvuru eler; çalışma izni hafif uyarı (e-postada belirtilir)', () => {
    expect(evaluate({ ...base, localEnrollmentRequired: true }, MY_CRITERIA, today).verdict).toBe('no');
    expect(evaluate({ ...base, applicationDeadline: '2026-11-01' }, MY_CRITERIA, today).verdict).toBe('no');
    const p = evaluate({ ...base, workPermitRequired: true }, MY_CRITERIA, today);
    expect(p.verdict).toBe('fit');
    expect(p.score).toBe(92);
  });
  test('dil: C1 yeterli, C2 ve başka dil uyarı; dijital staj +5', () => {
    expect(evaluate({ ...base, englishLevel: 'C2' }, MY_CRITERIA, today).verdict).toBe('ask');
    expect(evaluate({ ...base, otherLanguages: ['German (fluent)'] }, MY_CRITERIA, today).verdict).toBe('ask');
    const d = evaluate({ ...base, digital: true, paid: null }, MY_CRITERIA, today);
    expect(d.erasmusBonus).toBe(5);
    expect(d.score).toBe(100); // 100 - 3 (ücret yazmıyor) + 5, üst sınır 100
  });
});

describe('Erasmus uygunluğu v2', () => {
  test('küçük eksikler (ücretsiz, ücret yazmıyor) kararı "sor"a çevirmez; ağırlıkları farklı', () => {
    expect(evaluate({ ...base, paid: false }, MY_CRITERIA, today)).toMatchObject({ verdict: 'fit', score: 94 });
    expect(evaluate({ ...base, paid: null }, MY_CRITERIA, today)).toMatchObject({ verdict: 'fit', score: 97 });
    // tarihlerin hiç tutmaması ücretten çok daha ağır
    const none = evaluate({ ...base, startDate: '2027-11-01', endDate: '2028-01-31', durationMonths: 3 }, MY_CRITERIA, today);
    expect(none.verdict).toBe('ask');
    expect(none.score).toBe(75);
  });
  test('diller kullanıcının seviyesine göre; "artı" sayılan dil puanı etkilemez', () => {
    const langs = (l: JobFacts['languages']) => evaluate({ ...base, englishLevel: null, languages: l }, MY_CRITERIA, today);
    expect(langs([{ code: 'en', level: 'B2', required: true }]).verdict).toBe('fit');
    expect(langs([{ code: 'de', level: 'B2', required: false }]).score).toBe(100);
    expect(langs([{ code: 'de', level: 'C1', required: true }])).toMatchObject({ verdict: 'ask', score: 70 });
    const de = { ...MY_CRITERIA, languages: { ...MY_CRITERIA.languages, de: 'A2' as const } };
    expect(evaluate({ ...base, englishLevel: null, languages: [{ code: 'de', level: 'B1', required: true }] }, de, today).score).toBe(90);
    expect(evaluate({ ...base, englishLevel: null, languages: [{ code: 'de', level: 'C1', required: true }] }, de, today).score).toBe(75);
  });
  test('ana dil C2 değil "ana dil" yazılır ve her seviyeyi karşılar', () => {
    const r = evaluate({ ...base, englishLevel: null, languages: [{ code: 'tr', level: 'C2', required: true }] }, MY_CRITERIA, today);
    expect(MY_CRITERIA.languages.tr).toBe('native');
    expect(r.verdict).toBe('fit');
    expect(r.reasons.find((x) => x.code === 'lang-tr')?.text).toMatch(/sende ana dil/);
  });
  test('öğrenim düzeyi, mezun şartı ve AB kurumu eler', () => {
    expect(evaluate({ ...base, degreeLevels: ['master'] }, MY_CRITERIA, today).verdict).toBe('no');
    expect(evaluate({ ...base, degreeLevels: ['bachelor', 'master'] }, MY_CRITERIA, today).verdict).toBe('fit');
    expect(evaluate({ ...base, studentStatus: 'graduate' }, MY_CRITERIA, today).verdict).toBe('no');
    expect(evaluate({ ...base, excludedHost: true }, MY_CRITERIA, today).verdict).toBe('no');
    expect(evaluate({ ...base, degreeLevels: ['master'] }, MY_CRITERIA, today).score).toBeLessThanOrEqual(30);
  });
  test('bölüm: kullanıcının alanlarından biriyle örtüşmeli', () => {
    expect(evaluate({ ...base, fields: ['Industrial Engineering', 'Business'] }, MY_CRITERIA, today).verdict).toBe('fit');
    expect(evaluate({ ...base, fields: ['Computer Science'] }, MY_CRITERIA, today)).toMatchObject({ verdict: 'ask', score: 85 });
  });
  test('vize: başlangıca az kaldıysa uyarı, yoksa yalnızca bilgi', () => {
    const near = new Date(Date.UTC(2027, 5, 1)); // 1 Haziran 2027: başlangıca 30 gün
    expect(evaluate(base, MY_CRITERIA, near).reasons.find((r) => r.code === 'visa')).toMatchObject({ check: 'warn', weight: 15 });
    expect(evaluate(base, MY_CRITERIA, today).reasons.find((r) => r.code === 'visa')!.check).toBe('info');
  });
  test('son başvuruya 7 gün kala hatırlatır, puan düşmez', () => {
    const r = evaluate({ ...base, applicationDeadline: '2026-11-30' }, MY_CRITERIA, today);
    expect(r.score).toBe(100);
    expect(r.reasons.find((x) => x.code === 'deadline')!.check).toBe('info');
  });
  test('kesin tarihler varsa ayrıca yazan süre uyarı vermez', () => {
    expect(evaluate({ ...base, durationMonths: 6 }, MY_CRITERIA, today)).toMatchObject({ verdict: 'fit', score: 100 });
  });
  test('kayıtlı kriter eksikse varsayılan tamamlanır', () => {
    const c = withDefaults({ availableFrom: '2027-08-01', availableTo: '2027-10-15' });
    expect(c.languages.en).toBe('C1');
    expect(c.availableFrom).toBe('2027-08-01');
  });
});

describe('CV uyumu ve genel uyum', () => {
  test('zorunlu şart iki kat sayılır; kısmen yarım', () => {
    expect(requirementScore([])).toBeNull();
    expect(requirementScore([
      { text: 'Excel', kind: 'must', status: 'met', evidence: 'x' },
      { text: 'SAP', kind: 'must', status: 'missing', evidence: null },
      { text: 'Almanca', kind: 'nice', status: 'partial', evidence: 'A2' },
    ])).toBe(50); // (2 + 0 + 0.5) / 5
  });
  test('genel uyum: uygunluk %40, CV %60; uygun değilse en fazla 30', () => {
    expect(overallFit({ verdict: 'fit', score: 100 }, 70)).toBe(82);
    expect(overallFit({ verdict: 'no', score: 30 }, 95)).toBe(30);
  });
});

describe('yardımcılar', () => {
  test('HTML düz metne çevrilir, betikler atılır', () => {
    expect(htmlToText('<html><script>x=1</script><h1>Intern</h1><p>Rotterdam &amp; Delft</p></html>')).toBe('Intern\nRotterdam & Delft');
  });
  test('MIME: Türkçe konu kodlanır, ek ayrı parçada', () => {
    const m = buildMime({ to: 'a@b.com', subject: 'Başvuru – Doğru', body: 'Merhaba', attachments: [{ filename: 'CV.pdf', mimeType: 'application/pdf', data: new Uint8Array([37, 80, 68, 70]) }] }, 'B');
    expect(m).toContain('Subject: =?UTF-8?B?');
    expect(m).toContain('Content-Type: multipart/mixed; boundary="B"');
    expect(m).toContain('filename="CV.pdf"');
    expect(m).toContain('JVBERg==');
    expect(m.trim().endsWith('--B--')).toBe(true);
  });
  test('kabul mektubu tarihleri gün/ay/yıl', () => {
    const l = acceptanceLetter({ studentName: 'K', university: 'BUÜ', department: 'IE', host: 'Acme', role: 'Intern', criteria: MY_CRITERIA });
    expect(l).toContain('01/07/2027');
    expect(l).toContain('29/09/2027');
  });
});
