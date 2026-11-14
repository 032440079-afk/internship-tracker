import { setGlobalOptions } from 'firebase-functions/v2';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { MAX_INSTANCES, REGION } from './config.js';

setGlobalOptions({ region: REGION, maxInstances: MAX_INSTANCES });

// Altyapı denemesi: istemci ↔ Functions bağlantısını ve giriş kontrolünü doğrular. Faz 1'de gerçek uçlar eklenir.
export const ping = onCall((request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
  return { ok: true, uid: request.auth.uid, region: REGION };
});
