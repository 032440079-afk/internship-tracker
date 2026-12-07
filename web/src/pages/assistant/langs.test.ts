import { expect, test } from 'vitest';
import { langsToText, textToLangs } from './common';

test('ana dil C2 yerine sitenin dilindeki sözcükle yazılır ve geri okunur', () => {
  expect(langsToText({ tr: 'native', en: 'C1' }, 'ana dil')).toBe('tr:ana dil, en:C1');
  expect(textToLangs('tr:ana dil, en:c1, de:A2')).toEqual({ tr: 'native', en: 'C1', de: 'A2' });
  expect(textToLangs('tr: native; fr:anadil, xx:Z9')).toEqual({ tr: 'native', fr: 'native' });
});
