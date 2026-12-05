import { describe, expect, test } from 'vitest';
import { Batch, decode, encode, fieldPath, inc, serverTime, type Firestore } from './firestore.js';

const fake = { name: (p: string) => `projects/p/databases/(default)/documents/${p}` } as unknown as Firestore;

describe('Firestore REST biçimi', () => {
  test('değerler gidiş-dönüş aynı kalır', () => {
    const v = { a: 1, b: 1.5, c: 'x', d: true, e: null, f: [1, 'y'], g: { h: new Date('2026-11-14T00:00:00Z') } };
    expect(decode(encode(v))).toEqual(v);
    expect(encode(3)).toEqual({ integerValue: '3' });
  });
  test('tire içeren alan adı kaçışlanır', () => {
    expect(fieldPath('counts.08-11')).toBe('counts.`08-11`');
    expect(fieldPath('credits.jobs')).toBe('credits.jobs');
  });
  test('update yalnızca verilen alanları değiştirir, sayaçlar sunucuda artar', () => {
    const b = new Batch(fake).update('users/u', { 'credits.jobs': inc(-1), 'student.confirmed': true });
    const w = b.writes[0] as Record<string, any>;
    expect(w.updateMask.fieldPaths).toEqual(['student.confirmed']);
    expect(w.currentDocument).toEqual({ exists: true });
    expect(w.updateTransforms).toEqual([{ fieldPath: 'credits.jobs', increment: { integerValue: '-1' } }]);
    expect(w.update.fields.student.mapValue.fields.confirmed).toEqual({ booleanValue: true });
  });
  test('merge set: sayaç ve zaman dönüşümü, maske yalnızca düz alanlar', () => {
    const b = new Batch(fake).set('c/x', { schoolId: 'u', total: inc(1), counts: { '08-11': inc(1) }, at: serverTime() }, { merge: true });
    const w = b.writes[0] as Record<string, any>;
    expect(w.updateMask.fieldPaths).toEqual(['schoolId']);
    expect(w.updateTransforms).toEqual([
      { fieldPath: 'total', increment: { integerValue: '1' } },
      { fieldPath: 'counts.`08-11`', increment: { integerValue: '1' } },
      { fieldPath: 'at', setToServerValue: 'REQUEST_TIME' },
    ]);
  });
  test('create belge varsa başarısız olur', () => {
    const w = new Batch(fake).create('a/b', { x: 1 }).writes[0] as Record<string, any>;
    expect(w.currentDocument).toEqual({ exists: false });
  });
});
