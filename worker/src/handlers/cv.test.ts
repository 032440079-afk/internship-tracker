import { describe, expect, test } from 'vitest';
import { academicContext, checkPdf, CV_MAX_BYTES } from './assistant.js';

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
  test('700 KB üstü reddedilir', () => {
    expect(() => checkPdf(b64('%PDF' + 'x'.repeat(CV_MAX_BYTES)))).toThrow('cv_too_large');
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
