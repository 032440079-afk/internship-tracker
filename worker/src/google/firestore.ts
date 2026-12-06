/*
 * Firestore REST istemcisi (firebase-admin'in Workers'ta çalışmayan kısmının yerine; yalnızca kullandıklarımız).
 * - Değerler düz JS ↔ Firestore Value biçimine çevrilir. Tarih: Date. Tam sayı: integerValue.
 * - update(): noktalı alan yolları ("credits.jobs") yalnızca o alanı değiştirir (updateMask).
 * - Özel değerler: inc(n), serverTime(), arrayUnion(...) sunucuda uygulanır (fieldTransforms).
 * - Transaction: beginTransaction → transaction içinde okuma → commit; çakışmada (ABORTED) yeniden dener.
 * Emulator'da "Bearer owner" ile kurallar atlanır; canlıda servis hesabı token'ı kullanılır.
 */
import type { Env } from '../env.js';
import { accessToken } from './token.js';

type Json = null | boolean | number | string | Date | Json[] | { [k: string]: Json | Sentinel };
type Data = Record<string, unknown>;

class Sentinel { constructor(public kind: 'inc' | 'time' | 'union', public value?: unknown) {} }
export const inc = (n: number) => new Sentinel('inc', n);
export const serverTime = () => new Sentinel('time');
export const arrayUnion = (...v: unknown[]) => new Sentinel('union', v);

export interface FsValue { [k: string]: unknown }

export function encode(v: unknown): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  if (typeof v === 'object') return { mapValue: { fields: encodeFields(v as Data) } };
  throw new Error(`desteklenmeyen değer: ${typeof v}`);
}
function encodeFields(o: Data): Record<string, FsValue> {
  const f: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(o)) if (!(v instanceof Sentinel) && v !== undefined) f[k] = encode(v);
  return f;
}
export function decode(v: FsValue): unknown {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return new Date(v.timestampValue as string);
  if ('arrayValue' in v) return ((v.arrayValue as { values?: FsValue[] }).values ?? []).map(decode);
  if ('mapValue' in v) return decodeFields((v.mapValue as { fields?: Record<string, FsValue> }).fields ?? {});
  if ('referenceValue' in v) return v.referenceValue;
  return null;
}
export function decodeFields(f: Record<string, FsValue>): Data {
  return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, decode(v)]));
}

/** "credits.jobs" → `credits`.`jobs`; tire içeren segmentler ters tırnakla kaçışlanır. */
export function fieldPath(dotted: string): string {
  return dotted.split('.').map((s) => (/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(s) ? s : '`' + s.replace(/[`\\]/g, '\\$&') + '`')).join('.');
}

function transformsOf(data: Data, prefix = ''): unknown[] {
  const out: unknown[] = [];
  for (const [k, v] of Object.entries(data)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v instanceof Sentinel) {
      const fp = fieldPath(path);
      if (v.kind === 'inc') out.push({ fieldPath: fp, increment: encode(v.value) });
      else if (v.kind === 'time') out.push({ fieldPath: fp, setToServerValue: 'REQUEST_TIME' });
      else out.push({ fieldPath: fp, appendMissingElements: { values: (v.value as unknown[]).map(encode) } });
    } else if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      out.push(...transformsOf(v as Data, path));
    }
  }
  return out;
}
/** Sentinel olmayan yaprakların noktalı yolları (merge'deki updateMask için). Boş nesne kendisi yapraktır. */
function leafPaths(data: Data, prefix = ''): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v instanceof Sentinel || v === undefined) continue;
    const plain = v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
    if (plain && Object.keys(v as Data).length) out.push(...leafPaths(v as Data, path));
    else out.push(path);
  }
  return out;
}
/** {"a.b": 1, c: {d: 2}} → {a: {b: 1}, c: {d: 2}} */
function expandDotted(data: Data): Data {
  const out: Data = {};
  for (const [k, v] of Object.entries(data)) {
    const parts = k.split('.');
    let cur = out;
    parts.slice(0, -1).forEach((p) => { cur = (cur[p] ??= {}) as Data; });
    const last = parts.at(-1)!;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Sentinel) && cur[last] && typeof cur[last] === 'object') {
      Object.assign(cur[last] as Data, v);
    } else {
      cur[last] = v;
    }
  }
  return out;
}

export class Snap {
  constructor(public id: string, public path: string, private fields: Data | null) {}
  get exists() { return this.fields !== null; }
  data(): Data | undefined { return this.fields ?? undefined; }
  get(dotted: string): unknown {
    let cur: unknown = this.fields;
    for (const p of dotted.split('.')) cur = cur && typeof cur === 'object' ? (cur as Data)[p] : undefined;
    return cur;
  }
}

type Write = Record<string, unknown>;

export class Batch {
  writes: Write[] = [];
  constructor(private fs: Firestore) {}
  set(path: string, data: Data, opts: { merge?: boolean } = {}) {
    const expanded = expandDotted(data);
    const w: Write = { update: { name: this.fs.name(path), fields: encodeFields(expanded) } };
    const t = transformsOf(expanded);
    if (t.length) w.updateTransforms = t;
    if (opts.merge) w.updateMask = { fieldPaths: leafPaths(expanded).map(fieldPath) };
    this.writes.push(w);
    return this;
  }
  create(path: string, data: Data) {
    this.set(path, data);
    this.writes.at(-1)!.currentDocument = { exists: false };
    return this;
  }
  /** Belge yoksa hata (NOT_FOUND). Anahtarlar noktalı yol olabilir. */
  update(path: string, data: Data) {
    const expanded = expandDotted(data);
    const mask = Object.keys(data).filter((k) => !(data[k] instanceof Sentinel)).map(fieldPath);
    const w: Write = { update: { name: this.fs.name(path), fields: encodeFields(expanded) }, updateMask: { fieldPaths: mask }, currentDocument: { exists: true } };
    const t = transformsOf(expanded);
    if (t.length) w.updateTransforms = t;
    this.writes.push(w);
    return this;
  }
  delete(path: string) { this.writes.push({ delete: this.fs.name(path) }); return this; }
  async commit(transaction?: string) {
    if (!this.writes.length && !transaction) return;
    await this.fs.request(':commit', { writes: this.writes, ...(transaction ? { transaction } : {}) });
  }
}

export class FirestoreError extends Error {
  constructor(public status: number, public code: string, msg: string) { super(msg); }
}

export class Firestore {
  readonly root: string;
  private base: string;
  constructor(private env: Env) {
    this.root = `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
    this.base = env.FIRESTORE_EMULATOR_HOST ? `http://${env.FIRESTORE_EMULATOR_HOST}/v1` : 'https://firestore.googleapis.com/v1';
  }
  name(path: string) { return `${this.root}/${path}`; }

  private async headers() {
    const token = this.env.FIRESTORE_EMULATOR_HOST ? 'owner' : await accessToken(this.env.FIREBASE_SERVICE_ACCOUNT!);
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  }

  async request<T = unknown>(suffix: string, body?: unknown, method = 'POST', target = this.root): Promise<T> {
    const res = await fetch(`${this.base}/${target}${suffix}`, { method, headers: await this.headers(), body: body === undefined ? undefined : JSON.stringify(body) });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: { status?: string; message?: string } };
      throw new FirestoreError(res.status, err.error?.status ?? 'UNKNOWN', err.error?.message ?? res.statusText);
    }
    return (await res.json()) as T;
  }

  async get(path: string, transaction?: string): Promise<Snap> {
    const id = path.split('/').at(-1)!;
    if (transaction) {
      // İşlem içi okuma batchGet ile yapılır (tekil GET'in ?transaction parametresi emulator'da takılıyor).
      const rows = await this.request<{ found?: { fields?: Record<string, FsValue> }; missing?: string }[]>(':batchGet', { documents: [this.name(path)], transaction });
      const found = rows.find((r) => r.found)?.found;
      return new Snap(id, path, found ? decodeFields(found.fields ?? {}) : null);
    }
    const res = await fetch(`${this.base}/${this.name(path)}`, { headers: await this.headers() });
    if (res.status === 404) return new Snap(id, path, null);
    if (!res.ok) throw new FirestoreError(res.status, 'GET', await res.text());
    const doc = (await res.json()) as { fields?: Record<string, FsValue> };
    return new Snap(id, path, decodeFields(doc.fields ?? {}));
  }

  /** Eşitlik filtreli sorgu (tek alan). Bütün kullanımımız bu kadar. */
  async where(collection: string, field: string, value: unknown, limit = 500, transaction?: string): Promise<Snap[]> {
    const parts = collection.split('/');
    const collectionId = parts.pop()!;
    const parent = parts.length ? `${this.root}/${parts.join('/')}` : this.root;
    const rows = await this.request<{ document?: { name: string; fields?: Record<string, FsValue> } }[]>(':runQuery', {
      structuredQuery: {
        from: [{ collectionId }],
        where: { fieldFilter: { field: { fieldPath: fieldPath(field) }, op: 'EQUAL', value: encode(value) } },
        limit,
      },
      ...(transaction ? { transaction } : {}),
    }, 'POST', parent);
    return rows.filter((r) => r.document).map((r) => {
      const path = r.document!.name.slice(this.root.length + 1);
      return new Snap(path.split('/').at(-1)!, path, decodeFields(r.document!.fields ?? {}));
    });
  }

  batch() { return new Batch(this); }

  /** fn içinde tx.get ile okunanlar kilitlenir; yazmalar commit'te birlikte uygulanır. Çakışmada 5 kez denenir. */
  async runTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const { transaction } = await this.request<{ transaction: string }>(':beginTransaction', { options: { readWrite: {} } });
      const tx = new Tx(this, transaction);
      try {
        const result = await fn(tx);
        await tx.batch.commit(transaction);
        return result;
      } catch (e) {
        await this.request(':rollback', { transaction }).catch(() => {});
        const retry = e instanceof FirestoreError && (e.code === 'ABORTED' || e.status === 409);
        if (!retry || attempt >= 4) throw e;
        await new Promise((r) => setTimeout(r, 50 * 2 ** attempt + Math.random() * 50));
      }
    }
  }

  async listCollectionIds(docPath: string): Promise<string[]> {
    const r = await this.request<{ collectionIds?: string[] }>(':listCollectionIds', { pageSize: 100 }, 'POST', this.name(docPath));
    return r.collectionIds ?? [];
  }

  /** Belgeyi ve bütün alt koleksiyonlarını siler (firebase-admin recursiveDelete karşılığı). */
  async recursiveDelete(docPath: string): Promise<void> {
    for (const cid of await this.listCollectionIds(docPath)) {
      for (;;) {
        const r = await this.request<{ documents?: { name: string }[] }>(`/${cid}?pageSize=200&showMissing=true&mask.fieldPaths=__name__`, undefined, 'GET', this.name(docPath));
        const docs = r.documents ?? [];
        if (!docs.length) break;
        for (const d of docs) await this.recursiveDelete(d.name.slice(this.root.length + 1));
      }
    }
    await this.batch().delete(docPath).commit();
  }
}

export class Tx {
  batch: Batch;
  constructor(private fs: Firestore, public id: string) { this.batch = fs.batch(); }
  get(path: string) { return this.fs.get(path, this.id); }
  where(collection: string, field: string, value: unknown, limit?: number) { return this.fs.where(collection, field, value, limit, this.id); }
  set(path: string, data: Data, opts?: { merge?: boolean }) { this.batch.set(path, data, opts); }
  create(path: string, data: Data) { this.batch.create(path, data); }
  update(path: string, data: Data) { this.batch.update(path, data); }
  delete(path: string) { this.batch.delete(path); }
}

export type { Json, Data };
