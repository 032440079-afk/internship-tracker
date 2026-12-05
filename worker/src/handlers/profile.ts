/*
 * Öğrenci bilgisi düzeltme. Numaradan çıkarılan bölüm/sınıf yanlışsa kullanıcı düzeltir.
 * Düzeltme kod tablosunu da besler: aynı numara kodu için gelen seçimler codeCorrections'ta sayılır,
 * admin onaylayınca schools/{id}.overrides'a yazılır ve sonraki öğrenciler doğru sonucu görür.
 */
import { inc, serverTime } from '../google/firestore.js';
import type { Ctx } from '../lib/context.js';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireAdmin, requireMember } from '../lib/guard.js';
import { ApiError } from '../lib/http.js';
import { departmentChoices, type Overrides } from '../lib/student.js';
import { schoolById } from '../schools/index.js';

async function overridesFor(ctx: Ctx, schoolId: string): Promise<Overrides> {
  return ((await ctx.db.get(`schools/${schoolId}`)).get('overrides') ?? {}) as Overrides;
}

export async function schoolDepartments(ctx: Ctx) {
  const { uid, user } = await requireMember(ctx);
  await rateLimit(ctx, uid, 'profile');
  const school = user.schoolId ? schoolById(user.schoolId) : undefined;
  if (!school) return { school: null, departments: [] };
  return { school: school.name, departments: departmentChoices(school, await overridesFor(ctx, school.id)) };
}

export async function updateStudentInfo(ctx: Ctx, data: Record<string, unknown>) {
  const { uid, user } = await requireMember(ctx);
  await rateLimit(ctx, uid, 'profile');
  const school = user.schoolId ? schoolById(user.schoolId) : undefined;
  if (!school || !user.student) throw new ApiError('failed-precondition', 'no_school');

  const update: Record<string, unknown> = { 'student.confirmed': true };
  const deptCode = data.deptCode;
  if (deptCode !== undefined && deptCode !== user.student.deptCode) {
    const choice = departmentChoices(school, await overridesFor(ctx, school.id)).find((d) => d.code === deptCode);
    if (!choice) throw new ApiError('invalid-argument', 'department_invalid');
    Object.assign(update, {
      'student.deptCode': choice.code, 'student.department': choice.name, 'student.unit': choice.unit,
      'student.unitCode': choice.code.slice(0, 2), 'student.source': 'user',
    });
    const parsed: string = user.student.parsedDeptCode;
    if (parsed !== choice.code) {
      await ctx.db.batch().set(`codeCorrections/${school.id}_${parsed}`, {
        schoolId: school.id, deptCode: parsed, total: inc(1), counts: { [choice.code]: inc(1) }, updatedAt: serverTime(),
      }, { merge: true }).commit();
    }
  }
  const classYear = data.classYear;
  if (classYear !== undefined) {
    if (!Number.isInteger(classYear) || (classYear as number) < 1 || (classYear as number) > 8) throw new ApiError('invalid-argument', 'class_invalid');
    Object.assign(update, { 'student.classYear': classYear, 'student.classSource': 'user' });
  }
  await ctx.db.batch().update(`users/${uid}`, update).commit();
  logEvent(ctx, uid, 'student_info_updated', { deptChanged: deptCode !== undefined, classChanged: classYear !== undefined });
  return { ok: true };
}

// Admin: bir numara kodunun bölüm adını onaylar (düzeltme önerisinden ya da elle).
export async function approveCodeCorrection(ctx: Ctx, data: Record<string, unknown>) {
  requireAdmin(ctx);
  const school = schoolById(String(data.schoolId ?? ''));
  const deptCode = String(data.deptCode ?? '');
  const name = String(data.name ?? '').trim();
  if (!school || !/^\d{2}-\d{2}$/.test(deptCode) || !name || name.length > 120) throw new ApiError('invalid-argument', 'invalid');
  await ctx.db.batch()
    .set(`schools/${school.id}`, { overrides: { [deptCode]: name } }, { merge: true })
    .set(`codeCorrections/${school.id}_${deptCode}`, { approved: name }, { merge: true })
    .commit();
  return { ok: true };
}
