import { expect, test } from 'vitest';
import { MAX_INSTANCES, REGION } from './config.js';

test('bölge Avrupa, örnek sınırı düşük', () => {
  expect(REGION).toBe('europe-west1');
  expect(MAX_INSTANCES).toBeLessThanOrEqual(20);
});
