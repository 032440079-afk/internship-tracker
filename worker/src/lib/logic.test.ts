import { describe, expect, test } from 'vitest';
import { academicYearStart, departmentChoices, parseStudentEmail } from './student.js';
import { newInviteCode, normalizeCode } from './codes.js';
import { referralReward } from './rewards.js';
import { applyStrike, blockedReason, rateDecision } from './limits.js';
import { schoolForEmail, ULUDAG_FOR_TEST } from './testkit.js';

const NOV_2026 = new Date(Date.UTC(2026, 10, 14));

describe('öğrenci numarası', () => {
  test('032440079 → Mühendislik, Endüstri, 2024, 3. sınıf (2026-27)', () => {
    const s = parseStudentEmail('032440079@ogr.uludag.edu.tr', ULUDAG_FOR_TEST, NOV_2026)!;
    expect(s).toMatchObject({ unit: 'Mühendislik Fakültesi', department: 'Endüstri Mühendisliği', deptCode: '03-40',
      entryYear: 2024, classYear: 3, known: true });
  });
  test('akademik yıl eylülde başlar', () => {
    expect(academicYearStart(new Date(Date.UTC(2026, 7, 31)))).toBe(2025);
    expect(academicYearStart(new Date(Date.UTC(2026, 8, 1)))).toBe(2026);
    const s = parseStudentEmail('032640001@ogr.uludag.edu.tr', ULUDAG_FOR_TEST, new Date(Date.UTC(2026, 7, 1)))!;
    expect(s.classYear).toBe(0);   // girişi henüz başlamamış: sınıf bilinmiyor
  });
  test('tabloda olmayan kod bilinmiyor; admin onayı (override) tabloyu ezer', () => {
    const u = parseStudentEmail('032599001@ogr.uludag.edu.tr', ULUDAG_FOR_TEST, NOV_2026)!;
    expect(u.known).toBe(false);
    expect(u.unit).toBe('Mühendislik Fakültesi');
    const o = parseStudentEmail('032599001@ogr.uludag.edu.tr', ULUDAG_FOR_TEST, NOV_2026, { '03-99': 'Yapay Zekâ Mühendisliği' })!;
    expect(o).toMatchObject({ known: true, department: 'Yapay Zekâ Mühendisliği' });
  });
  test('numara olmayan adres çözülmez; okul alan adından bulunur', () => {
    expect(parseStudentEmail('ad.soyad@ogr.uludag.edu.tr', ULUDAG_FOR_TEST)).toBeNull();
    expect(schoolForEmail('X@OGR.ULUDAG.EDU.TR')?.id).toBe('uludag');
    expect(schoolForEmail('x@uludag.edu.tr')).toBeUndefined();   // personel adresi öğrenci değil
    expect(schoolForEmail('x@gmail.com')).toBeUndefined();
  });
  test('bölüm listesi tekil ve sıralı', () => {
    const list = departmentChoices(ULUDAG_FOR_TEST);
    const eee = list.filter((d) => d.name === 'Elektrik-Elektronik Mühendisliği' && d.unit === 'Mühendislik Fakültesi');
    expect(eee).toHaveLength(1);
    expect(list.length).toBeGreaterThan(60);
  });
});

describe('davet kodu', () => {
  test('üretilen kod karıştırılabilir harf içermez ve normalize edilir', () => {
    for (let i = 0; i < 200; i++) expect(newInviteCode()).toMatch(/^[A-HJ-KM-NP-Z2-9]{8}$/);
    expect(normalizeCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(normalizeCode('ab')).toBeNull();
    expect(normalizeCode(123)).toBeNull();
    expect(normalizeCode('../x')).toBeNull();
  });
});

describe('davet ödülü', () => {
  test('her davette +3 ilan, her 3.de +1 ön yazı', () => {
    expect(referralReward(1)).toEqual({ jobs: 3, coverLetters: 0 });
    expect(referralReward(2)).toEqual({ jobs: 3, coverLetters: 0 });
    expect(referralReward(3)).toEqual({ jobs: 3, coverLetters: 1 });
    expect(referralReward(6)).toEqual({ jobs: 3, coverLetters: 1 });
  });
});

describe('aşırı kullanım', () => {
  test('sınır, aşım ve aşırı kullanım', () => {
    expect(rateDecision(10, 10)).toBe('ok');
    expect(rateDecision(11, 10)).toBe('limited');
    expect(rateDecision(30, 10)).toBe('abuse');
  });
  test('ilk ihlal 24 saat askı, ikincisi yasak', () => {
    const now = 1_000_000;
    const first = applyStrike({ strikes: 0, suspendedUntil: null, banned: false }, now);
    expect(first).toEqual({ strikes: 1, suspendedUntil: now + 24 * 3600_000, banned: false });
    expect(blockedReason(first, now + 1000)).toBe('suspended');
    expect(blockedReason(first, now + 25 * 3600_000)).toBeNull();
    expect(applyStrike(first, now).banned).toBe(true);
  });
});
