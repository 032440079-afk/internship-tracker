import './lib/options.js';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { REGION } from './config.js';

export { join } from './handlers/join.js';
export { checkInvite, createInvites, disableInvite } from './handlers/invites.js';
export { schoolDepartments, updateStudentInfo, approveCodeCorrection } from './handlers/profile.js';
export { sendFeedback } from './handlers/feedback.js';
export { track } from './handlers/events.js';
export { deleteAccount } from './handlers/account.js';
export { setUserStatus } from './handlers/admin.js';
export { aiSelfTest } from './handlers/ai.js';

// Altyapı denemesi: istemci ↔ Functions bağlantısını ve giriş kontrolünü doğrular.
export const ping = onCall((request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
  return { ok: true, uid: request.auth.uid, region: REGION };
});
