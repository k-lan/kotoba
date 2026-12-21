import { api } from "./contracts.ts";

type LookupEvent = { id: string; kind: string; at: number; session: string };
let connection: Promise<IDBDatabase> | undefined;

function open() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("kotoba-lookups", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("pending", { keyPath: "id" });
      store.createIndex("time", "at");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = db.onversionchange = () => {
        connection = undefined;
        db.close();
      };
      resolve(db);
    };
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function transaction(mode: IDBTransactionMode, run: (store: IDBObjectStore) => void) {
  const db = await open();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("pending", mode);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    run(tx.objectStore("pending"));
  });
}

async function send(rows: LookupEvent[]) {
  const body = JSON.stringify(rows);
  if (rows.length > 1 && new TextEncoder().encode(body).length > 65536) {
    const middle = Math.ceil(rows.length / 2);
    await send(rows.slice(0, middle));
    await send(rows.slice(middle));
    return;
  }
  const result = await fetch(api.events, {
    method: "POST", body, priority: "low", signal: AbortSignal.timeout(15000),
  });
  if (!result.ok) throw new Error("履歴を同期できませんでした。");
}

export async function drainLookups(
  read: () => Promise<LookupEvent[]>,
  upload: (rows: LookupEvent[]) => Promise<void>,
  remove: (rows: LookupEvent[]) => Promise<void>,
) {
  let changed = false;
  for (;;) {
    const batch = await read();
    if (!batch.length) return changed;
    await upload(batch);
    await remove(batch);
    if (batch.some(row => row.kind !== "dictionaryView")) changed = true;
  }
}

let timer: number | undefined;
let retry = 5000;
let saving = false;
let onSync = () => {};

function schedule(delay: number) {
  if (timer !== undefined || !navigator.onLine) return;
  timer = window.setTimeout(sync, delay);
}

async function sync() {
  window.clearTimeout(timer);
  timer = undefined;
  if (saving || !navigator.onLine) return;
  saving = true;
  try {
    const changed = await drainLookups(async () => {
      let rows: LookupEvent[] = [];
      await transaction("readonly", store => {
        const request = store.index("time").getAll(undefined, 25);
        request.onsuccess = () => { rows = request.result; };
      });
      return rows;
    }, send, rows => transaction("readwrite", store => {
      for (const row of rows) store.delete(row.id);
    }));
    retry = 5000;
    if (changed) onSync();
  } catch {
    schedule(retry);
    retry = Math.min(300000, retry * 2);
  } finally {
    saving = false;
  }
}

export function startLookupSync(refresh: () => void) {
  onSync = refresh;
  window.addEventListener("online", sync);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void sync();
  });
  void sync();
}

export async function queueLookups(rows: LookupEvent[]) {
  try {
    await transaction("readwrite", store => {
      for (const row of rows) store.put(row);
    });
  } catch {
    await send(rows);
    onSync();
    return;
  }
  schedule(3000);
}
