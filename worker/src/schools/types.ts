export interface School {
  id: string;
  name: string;
  /** İngilizce resmi ad (ör. kabul mektubu, e-posta imzası) */
  nameEn?: string;
  /** Öğrenci e-postalarının alan adı (küçük harf) */
  domain: string;
  source: string;
  /** FF → birim adı */
  units: Record<string, string>;
  /** "FF-BB" → bölüm/program adı */
  departments: Record<string, string>;
}
