/*
 * İstemciyle sözleşme (eski Firebase callable biçimine benzer): POST /call/<ad>, gövde {data}, yanıt {result}
 * ya da {error: {status, message, details}}. `message` her zaman kısa bir koddur (ör. "invite_used_up");
 * arayüz onu kendi diline çevirir.
 */
export type ErrorStatus =
  | 'unauthenticated' | 'permission-denied' | 'not-found' | 'failed-precondition' | 'invalid-argument'
  | 'resource-exhausted' | 'unavailable' | 'internal';

const HTTP: Record<ErrorStatus, number> = {
  unauthenticated: 401, 'permission-denied': 403, 'not-found': 404, 'failed-precondition': 400,
  'invalid-argument': 400, 'resource-exhausted': 429, unavailable: 503, internal: 500,
};

export class ApiError extends Error {
  constructor(public status: ErrorStatus, message: string, public details?: unknown) { super(message); }
  get http() { return HTTP[this.status]; }
}
