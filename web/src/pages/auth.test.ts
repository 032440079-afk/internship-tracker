import { describe, expect, it } from 'vitest';
import { authErrorKey, passwordProblem } from './SignIn';

describe('şifre kuralı', () => {
  it('kısa, harfsiz ya da rakamsız şifre reddedilir', () => {
    expect(passwordProblem('a1')).toBe('short');
    expect(passwordProblem('abcdefgh')).toBe('weak');
    expect(passwordProblem('12345678')).toBe('weak');
    expect(passwordProblem('şifre2026')).toBeNull();
  });
  it('tekrar eşleşmezse uyarır', () => {
    expect(passwordProblem('staj2026x', 'staj2026y')).toBe('mismatch');
    expect(passwordProblem('staj2026x', 'staj2026x')).toBeNull();
  });
});

describe('giriş hataları', () => {
  it('hesabın var olup olmadığını sızdırmaz', () => {
    for (const code of ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found']) {
      expect(authErrorKey({ code })).toBe('auth.errors.badLogin');
    }
    expect(authErrorKey({ code: 'auth/too-many-requests' })).toBe('auth.errors.tooMany');
    expect(authErrorKey(new Error('x'))).toBe('errors.generic');
  });
});
