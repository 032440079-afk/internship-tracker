/*
 * Öğrenci bilgisi düzeltme. Numaradan çıkarılan bölüm/sınıf yanlışsa kullanıcı düzeltir.
 * Düzeltme kod tablosunu da besler: aynı numara kodu için gelen seçimler codeCorrections'ta sayılır,
 * admin onaylayınca schools/{id}.overrides'a yazılır ve sonraki öğrenciler doğru sonucu görür.
 */
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../lib/admin.js';
import { logEvent } from '../lib/events.js';
import { rateLimit, requireAdmin, requireMember } from '../lib/guard.js';
import { departmentChoices, type Overrides } from '../lib/student.js';
import { schoolById } from '../schools/index.js';

async function overridesFor(schoolId: string): Promise<Overrides> {
  return (await db.doc(`schools/${schoolId}`).get()).get('overrides') ?? {};
}

export const schoolDepartments = onCall(async (req) => {
  const { uid, user } = await requireMember(req);
  await rateLimit(uid, 'profile');
  const school = user.schoolId ? schoolById(user.schoolId) : undefined;
  if (!school) return { school: null, departments: [] };
  return { school: school.name, departments: departmentChoices(school, await overridesFor(school.id)) };
});

export const updateStudentInfo = onCall(async (req) => {
  const { uid, user } = await requireMember(req);
  await rateLimit(uid, 'profile');
  const school = user.schoolId ? schoolById(user.schoolId) : undefined;
  if (!school || !user.student) throw new HttpsError('failed-precondition', 'no_school');

  const update: Record<string, unknown> = { 'student.confirmed': true };
  const deptCode = req.data?.deptCode;
  if (deptCode !== undefined && deptCode !== user.student.deptCode) {
    const choice = departmentChoices(school, await overridesFor(school.id)).find((d) => d.code === deptCode);
    if (!choice) throw new HttpsError('invalid-argument', 'department_invalid');
    Object.assign(update, {
      'student.deptCode': choice.code, 'student.department': choice.name, 'student.unit': choice.unit,
      'student.unitCode': choice.code.slice(0, 2), 'student.source': 'user',
    });
    const parsed: string = user.student.parsedDeptCode;
    if (parsed !== choice.code) {
      await db.doc(`codeCorrections/${school.id}_${parsed}`).set({
        schoolId: school.id, deptCode: parsed, total: FieldValue.increment(1),
        counts: { [choice.code]: FieldValue.increment(1) }, updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
  }
  const classYear = req.data?.classYear;
  if (classYear !== undefined) {
    if (!Number.isInteger(classYear) || classYear < 1 || classYear > 8) throw new HttpsError('invalid-argument', 'class_invalid');
    Object.assign(update, { 'student.classYear': classYear, 'student.classSource': 'user' });
  }
  await db.doc(`users/${uid}`).update(update);
  await logEvent(uid, 'student_info_updated', { deptChanged: deptCode !== undefined, classChanged: classYear !== undefined });
  return { ok: true };
});

// Admin: bir numara kodunun bölüm adını onaylar (düzeltme önerisinden ya da elle).
export const approveCodeCorrection = onCall(async (req) => {
  requireAdmin(req);
  const school = schoolById(String(req.data?.schoolId ?? ''));
  const deptCode = String(req.data?.deptCode ?? '');
  const name = String(req.data?.name ?? '').trim();
  if (!school || !/^\d{2}-\d{2}$/.test(deptCode) || !name || name.length > 120) throw new HttpsError('invalid-argument', 'invalid');
  await db.doc(`schools/${school.id}`).set({ overrides: { [deptCode]: name } }, { merge: true });
  await db.doc(`codeCorrections/${school.id}_${deptCode}`).set({ approved: name }, { merge: true });
  return { ok: true };
});
