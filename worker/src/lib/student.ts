/*
 * Öğrenci numarasından birim, bölüm, giriş yılı ve sınıf tahmini.
 * Tahmin yanlış olabilir (hazırlık yılı, yatay geçiş, tabloda olmayan yeni bölüm): kullanıcı her zaman düzeltebilir.
 */
import type { School } from '../schools/index.js';

export interface StudentInfo {
  studentNo: string;
  unitCode: string;
  unit: string | null;
  deptCode: string;            // "FF-BB"
  department: string | null;
  entryYear: number;
  /** Akademik yıla göre tahmini sınıf (1'den başlar); 0 = hesaplanamadı */
  classYear: number;
  /** Bölüm adı tablodan bulunamadıysa false: arayüz kullanıcıdan seçmesini ister */
  known: boolean;
}

export type Overrides = Record<string, string>;

/** Eylülde yeni akademik yıl başlar: 2026-11 → 2026-27 akademik yılı. */
export function academicYearStart(now: Date): number {
  return now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
}

export function parseStudentEmail(email: string, school: School, now = new Date(), overrides: Overrides = {}): StudentInfo | null {
  const local = email.trim().toLowerCase().split('@')[0] ?? '';
  const m = /^(\d{2})(\d{2})(\d{2})(\d{3})$/.exec(local);
  if (!m) return null;
  const [, ff, yy, bb] = m;
  const deptCode = `${ff}-${bb}`;
  const entryYear = 2000 + Number(yy);
  const start = academicYearStart(now);
  const classYear = entryYear <= start ? start - entryYear + 1 : 0;
  const department = overrides[deptCode] ?? school.departments[deptCode] ?? null;
  return {
    studentNo: local,
    unitCode: ff,
    unit: school.units[ff] ?? null,
    deptCode,
    department,
    entryYear,
    classYear,
    known: department !== null,
  };
}

/** Düzeltme ekranı için okulun bütün bölümleri (tabloda + admin'in onayladıkları), ada göre sıralı ve tekil. */
export function departmentChoices(school: School, overrides: Overrides = {}): { code: string; unit: string; name: string }[] {
  const all = { ...school.departments, ...overrides };
  const seen = new Set<string>();
  return Object.entries(all)
    .map(([code, name]) => ({ code, unit: school.units[code.slice(0, 2)] ?? '', name }))
    .filter((d) => {
      const k = `${d.unit}|${d.name}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.unit.localeCompare(b.unit, 'tr') || a.name.localeCompare(b.name, 'tr'));
}
