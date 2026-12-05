import { describe, expect, it } from 'vitest';
import { durationMatches, mergeJobs, normUrl } from './Jobs';

describe('süre filtresi', () => {
  it('tek değerli süre yalnızca kendi kovasında', () => {
    expect(durationMatches({ durationMonths: 3 }, 'short')).toBe(true);
    expect(durationMatches({ durationMonths: 3 }, 'mid')).toBe(false);
    expect(durationMatches({ durationMonths: 6 }, 'long')).toBe(true);
  });
  it('aralık kesiştiği her kovada görünür', () => {
    const j = { durationMonths: 3, durationMaxMonths: 6 };
    expect(durationMatches(j, 'short')).toBe(true);
    expect(durationMatches(j, 'mid')).toBe(true);
    expect(durationMatches(j, 'long')).toBe(true);
  });
  it('süresi bilinmeyen yalnızca "belirtilmemiş"te', () => {
    expect(durationMatches({ durationMonths: null }, 'unknown')).toBe(true);
    expect(durationMatches({ durationMonths: null }, 'short')).toBe(false);
    expect(durationMatches({ durationMonths: 4 }, 'unknown')).toBe(false);
    expect(durationMatches({ durationMonths: null }, '')).toBe(true);
  });
});

describe('ilan linki eşleştirme', () => {
  it('www, sondaki / ve izleme parametreleri yok sayılır', () => {
    expect(normUrl('https://www.Example.com/jobs/1/?utm_source=x&id=5')).toBe(normUrl('https://example.com/jobs/1?id=5'));
  });
});

describe('ilan dizini birleştirme', () => {
  const j = (id: string, url: string, foundAt: string, extra = {}) => ({ id, title: id, company: 'A', url, foundAt, ...extra });
  it('aynı kimlik ya da aynı bağlantı ikinci kez listelenmez; en yeni başta', () => {
    const list = mergeJobs([
      [j('a', 'https://x.example/jobs/1?utm_source=li', '2026-11-01')],
      [j('a', 'https://x.example/jobs/1', '2026-11-02'), j('b', 'https://x.example/jobs/1/', '2026-11-03'), j('c', 'https://y.example/2', '2026-11-04')],
    ]);
    expect(list.map((x) => x.id)).toEqual(['c', 'a']);
  });
  it('birleştirilmiş ilanın diğer bağlantıları da tekrar sayılır', () => {
    const list = mergeJobs([[j('a', 'https://x.example/1', '2026-11-01', { links: [{ url: 'https://x.example/1' }, { url: 'https://agg.example/9' }] }),
      j('b', 'https://agg.example/9', '2026-11-02')]]);
    expect(list.map((x) => x.id)).toEqual(['a']);
  });
});
