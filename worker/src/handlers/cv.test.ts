import { describe, expect, test } from 'vitest';
import { academicContext, AI_DOC_KINDS, checkPdf, CV_MAX_BYTES, DOC_KINDS, splitParts } from './assistant.js';

const b64 = (s: string) => btoa(s);

describe('CV PDF doğrulama', () => {
  test('geçerli PDF kabul edilir, ham boyut döner', () => {
    expect(checkPdf(b64('%PDF-1.7 deneme'))).toBe('%PDF-1.7 deneme'.length);
  });
  test('PDF olmayan, bozuk base64 ve boş veri reddedilir', () => {
    expect(() => checkPdf(b64('PK\u0003\u0004 docx'))).toThrow('cv_not_pdf');
    expect(() => checkPdf('bu base64 değil!')).toThrow('cv_not_pdf');
    expect(() => checkPdf('')).toThrow('cv_not_pdf');
  });
  test('4 MB üstü reddedilir; taranmış belge boyutu (1.5 MB) kabul edilir', () => {
    expect(() => checkPdf(b64('%PDF' + 'x'.repeat(CV_MAX_BYTES)))).toThrow('cv_too_large');
    expect(checkPdf(b64('%PDF' + 'x'.repeat(1_500_000)))).toBe(1_500_004);
  });
  test('büyük PDF Firestore sınırına sığan parçalara bölünür, birleşince aynı', () => {
    const big = b64('%PDF' + 'y'.repeat(2_000_000));
    const parts = splitParts(big);
    expect(parts.length).toBe(3);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(900_000);
    expect(parts.join('')).toBe(big);
    expect(splitParts(b64('%PDF-1'))).toHaveLength(1);
  });
});

describe('transkript ve öğrenci belgesi bağlamı', () => {
  test('not ortalaması, güçlü dersler ve kayıt bilgisi modele kısa metin olarak gider', () => {
    const ctx = academicContext({
      transcript: { summary: { school: 'BUÜ', faculty: null, department: 'Industrial Engineering', degreeLevel: 'bachelor', studentNo: null,
        gpa: '3.21', gpaScale: 4, creditsCompleted: 180, classYear: 3, highlights: ['Operations Research'],
        courses: [{ code: 'END301', name: 'Yöneylem Araştırması', nameEn: 'Operations Research', grade: 'AA', credits: 6, term: null },
          { code: null, name: 'Staj', nameEn: 'Internship', grade: null, credits: null, term: null }] } },
      studentCert: { summary: { enrolled: true, department: 'Industrial Engineering', school: 'BUÜ', classYear: 3, issueDate: '2026-11-01' } },
    });
    expect(ctx).toContain('GPA 3.21/4');
    expect(ctx).toContain('Operations Research (AA)');
    expect(ctx).not.toContain('Internship');
    expect(ctx).toContain('STUDENT CERTIFICATE: active student');
    expect(academicContext({})).toBe('');
  });
});

describe('noter onaylı zorunlu staj belgesi', () => {
  test('belge türlerinde var ama AI\'a giden belgelerde yok', () => {
    expect(DOC_KINDS).toContain('internshipCert');
    expect(AI_DOC_KINDS).toEqual(['cv', 'transcript', 'studentCert']);
  });
  test('modele giden bağlama girmez', () => {
    expect(academicContext({ internshipCert: { summary: { name: 'Gizli Ad', note: 'noter' } } } as never)).toBe('');
  });
});
