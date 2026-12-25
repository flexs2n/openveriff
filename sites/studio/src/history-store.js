const DB_NAME = "openveriff-workbench-v1";
const DB_VERSION = 1;
const STORE_NAME = "verification_runs";
const MAX_RUNS = 50;

export class VerificationHistoryStore {
  constructor() {
    this.memoryRuns = [];
    this.dbPromise = null;
  }

  hasIndexedDb() {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  }

  openDb() {
    if (!this.hasIndexedDb()) return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
          store.createIndex("createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch(() => null);
    return this.dbPromise;
  }

  async saveRun(record) {
    const clean = structuredClone(record);
    const db = await this.openDb();
    if (!db) {
      this.memoryRuns = [clean, ...this.memoryRuns.filter((r) => r.id !== clean.id)].slice(0, MAX_RUNS);
      return clean;
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(clean);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const all = await this.listRuns();
    if (all.length > MAX_RUNS) {
      const excess = all.slice(MAX_RUNS);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        for (const old of excess) {
          store.delete(old.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    return clean;
  }

  async listRuns() {
    const db = await this.openDb();
    if (!db) {
      return [...this.memoryRuns].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    }
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  async getRun(id) {
    const db = await this.openDb();
    if (!db) {
      return this.memoryRuns.find((r) => r.id === id) || null;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async deleteRun(id) {
    const db = await this.openDb();
    if (!db) {
      this.memoryRuns = this.memoryRuns.filter((r) => r.id !== id);
      return true;
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  }

  async clearAll() {
    const db = await this.openDb();
    if (!db) {
      this.memoryRuns = [];
      return true;
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  }
}
