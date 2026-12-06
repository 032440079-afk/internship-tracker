// Karıştırılabilecek harfler (0/O, 1/I/L) yok: kod sesli okunup elle yazılabilsin.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newInviteCode(length = 8): string {
  // Reddetmeli örnekleme: 256 alfabe uzunluğuna tam bölünmediği için bazı harfler daha sık çıkmasın
  const limit = 256 - (256 % ALPHABET.length);
  let s = '';
  while (s.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < limit && s.length < length) s += ALPHABET[b % ALPHABET.length];
    }
  }
  return s;
}

export function normalizeCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const c = input.trim().toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{6,12}$/.test(c) ? c : null;
}
