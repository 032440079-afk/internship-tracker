import type { School } from './types.js';
import { ULUDAG } from './uludag.js';

export type { School } from './types.js';

// Yeni okul eklemek: aynı biçimde bir dosya + bu listeye bir satır.
export const SCHOOLS: readonly School[] = [ULUDAG];

export function schoolForEmail(email: string): School | undefined {
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  return SCHOOLS.find((s) => s.domain === domain);
}

export function schoolById(id: string): School | undefined {
  return SCHOOLS.find((s) => s.id === id);
}
