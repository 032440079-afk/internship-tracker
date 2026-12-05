import { describe, expect, it } from 'vitest';
import { durationMatches, normUrl } from './Jobs';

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
