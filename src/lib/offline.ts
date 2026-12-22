"use client";
/**
 * Notes typed while the connection is down. They wait on this device, encrypted with a key the browser will not
 * give out, and are sent under the same person's sign-in when the connection returns. Each carries its own key, so
 * sending twice saves once.
 */
interface Waiting { id: string; user: string; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("caresync", 1); r.onupgradeneeded = () => { r.result.createObjectStore("keys"); r.result.createObjectStore("notes", { keyPath: "id" }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function run<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((ok, no) => { const t = db.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => { db.close(); ok(r.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; });
}
async function key(): Promise<CryptoKey> {
  const have = await run<CryptoKey | undefined>("keys", "readonly", (s) => s.get("k")); if (have) return have;
  const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await run("keys", "readwrite", (s) => s.put(k, "k")); return k;
}
export async function keep(user: string, note: Record<string, string>) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), id = note.client_key!;
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(JSON.stringify(note)));
  await run("notes", "readwrite", (s) => s.put({ id, user, iv, data } satisfies Waiting));
  window.dispatchEvent(new Event("caresync-notes"));
}
export async function waiting(user: string): Promise<Record<string, string>[]> {
  const rows = (await run<Waiting[]>("notes", "readonly", (s) => s.getAll())).filter((w) => w.user === user), k = rows.length ? await key() : null;
  return Promise.all(rows.map(async (w) => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: w.iv }, k!, w.data)))));
}
export const sent = (id: string) => run("notes", "readwrite", (s) => s.delete(id));
