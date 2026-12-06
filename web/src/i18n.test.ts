import { describe, expect, test } from 'vitest';
import { initialLang } from './i18n';
import tr from './locales/tr.json';
import en from './locales/en.json';

function keys(o: object, prefix = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]);
}

describe('dil', () => {
  test('kayıtlı dil önceliklidir, yoksa tarayıcı dili', () => {
    expect(initialLang('en', 'tr-TR')).toBe('en');
    expect(initialLang(null, 'tr-TR')).toBe('tr');
    expect(initialLang(null, 'de-DE')).toBe('en');
    expect(initialLang('fr', 'tr')).toBe('tr');
  });
  test('Türkçe ve İngilizce dosyalarda aynı anahtarlar var', () => {
    expect(keys(en).sort()).toEqual(keys(tr).sort());
  });
});
