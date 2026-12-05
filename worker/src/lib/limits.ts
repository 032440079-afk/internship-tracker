import { ABUSE_FACTOR, SUSPEND_HOURS } from '../config.js';

/** Pencere içindeki sayaca göre karar. `count` bu istek dahil. */
export function rateDecision(count: number, limit: number): 'ok' | 'limited' | 'abuse' {
  if (count <= limit) return 'ok';
  if (count >= limit * ABUSE_FACTOR) return 'abuse';
  return 'limited';
}

export interface AbuseState { strikes: number; suspendedUntil: number | null; banned: boolean }

/** Aşırı kullanım tespit edilince yeni durum: ilk seferde 24 saat askı, sonrakinde kalıcı yasak. */
export function applyStrike(prev: AbuseState, nowMs: number): AbuseState {
  const strikes = prev.strikes + 1;
  if (strikes >= 2) return { strikes, suspendedUntil: null, banned: true };
  return { strikes, suspendedUntil: nowMs + SUSPEND_HOURS * 3600_000, banned: false };
}

export function blockedReason(s: Partial<AbuseState> | undefined, nowMs: number): 'banned' | 'suspended' | null {
  if (!s) return null;
  if (s.banned) return 'banned';
  if (s.suspendedUntil && s.suspendedUntil > nowMs) return 'suspended';
  return null;
}
