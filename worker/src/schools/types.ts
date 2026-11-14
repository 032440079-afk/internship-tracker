export interface School {
  id: string;
  name: string;
  /** Öğrenci e-postalarının alan adı (küçük harf) */
  domain: string;
  source: string;
  /** FF → birim adı */
  units: Record<string, string>;
  /** "FF-BB" → bölüm/program adı */
  departments: Record<string, string>;
}
