// Tarayıcıya özel küçük hatırlatmalar (giriş e-postası, bekleyen davet kodu). Depolama kapalıysa sessizce geçer.
export const keys = { email: 'intern.email', invite: 'intern.invite' } as const;

export function remember(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* gizli mod */ }
}
export function recall(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function forget(key: string) {
  try { localStorage.removeItem(key); } catch { /* gizli mod */ }
}
