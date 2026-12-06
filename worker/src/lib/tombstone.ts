import { sha256Hex } from '../google/b64.js';

/*
 * Silinen hesabın izi: e-postanın özeti (adresin kendisi değil) + yasaklı mıydı + deneme kotasını kullandı mı.
 * Neden: yoksa yasaklanan ya da kotası biten kişi hesabını silip aynı okul adresiyle sıfırdan başlayabilirdi.
 * Kötüye kullanımı önleme meşru menfaatine dayanır; gizlilik metninde belirtilir.
 */
export function tombstoneId(email: string): Promise<string> {
  return sha256Hex(email.trim().toLowerCase());
}
