import { describe, expect, test } from 'vitest';
import { findTells, safeRewrite, tellCount } from './humanize.js';
import { draftSystem } from './prompts.js';
import { MY_CRITERIA } from './criteria.js';

const aiText = `Dear Hiring Team,
I am writing to express my interest in the Supply Chain Intern role — I am truly passionate about logistics!
Moreover, I believe I would be a great fit, as I am eager to leverage my skills in this dynamic, fast-paced environment.
Thank you for your consideration.`;

const humanText = `Dear Ms. Jansen,
I'm a third-year Industrial Engineering student at Bursa Uludağ University and I'd like to join your supply chain team
as an Erasmus+ trainee from 1 July 2027 to 29 September 2027. In my production planning course I built an Excel model
that cut a simulated stock-out rate by 18%.
Best regards,
Kaan`;

describe('humanizer: yapay zekâ izleri', () => {
  test('tipik yapay zekâ metninde izleri bulur', () => {
    const t = findTells(aiText);
    const keys = t.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(['emDash', 'opener', 'closer', 'enthusiasm', 'buzzword', 'fit', 'transition', 'exclaim']));
    expect(t.find((x) => x.key === 'buzzword')!.examples).toEqual(expect.arrayContaining(['leverage', 'dynamic', 'fast-paced']));
    expect(tellCount(t)).toBeGreaterThanOrEqual(10);
    expect(t.find((x) => x.key === 'transition')!.examples).toEqual(['moreover,']);
  });
  test('sade, somut metin temiz çıkar', () => {
    expect(findTells(humanText)).toEqual([]);
  });
  test('sözcük sınırına bakar: "landscape" iz, "landscaping" değil', () => {
    expect(findTells('We do landscaping.')).toEqual([]);
    expect(findTells('In the current landscape.')[0].key).toBe('buzzword');
  });
});

describe('humanizer: güvenli yeniden yazım', () => {
  const keep = ['Kaan', '1 July 2027', '29 September 2027'];
  test('imza ve tarihler korunduysa kabul', () => {
    expect(safeRewrite(humanText, humanText.replace("I'd like to", 'I want to'), keep)).toBe(true);
  });
  test('tarih ya da imza kaybolursa ret', () => {
    expect(safeRewrite(humanText, humanText.replace('1 July 2027', 'July'), keep)).toBe(false);
    expect(safeRewrite(humanText, humanText.replace('Kaan', ''), keep)).toBe(false);
  });
  test('çok uzayan ya da boş metin ret', () => {
    expect(safeRewrite(humanText, humanText.repeat(2), keep)).toBe(false);
    expect(safeRewrite(humanText, '  ', keep)).toBe(false);
  });
  test('taslak talimatı üslup kurallarını içerir', () => {
    const s = draftSystem({ hostType: 'company', criteria: MY_CRITERIA, facts: '', signature: 'Kaan' });
    expect(s).toContain('No em dashes');
    expect(s).toContain('passionate');
  });
});
