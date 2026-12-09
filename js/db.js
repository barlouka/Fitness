// Accès aux données locales (IndexedDB)
const DB_NAME = 'fitness-suivi';
const DB_VERSION = 1;
const STORES = ['machines', 'programs', 'sessions', 'meta'];

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ['machines', 'programs', 'sessions']) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const db = {
  all: store => tx(store, 'readonly', s => s.getAll()).then(r => r || []),
  get: (store, id) => tx(store, 'readonly', s => s.get(id)),
  put: (store, obj) => tx(store, 'readwrite', s => s.put(obj)),
  del: (store, id) => tx(store, 'readwrite', s => s.delete(id)),
  getMeta: key => tx('meta', 'readonly', s => s.get(key)),
  setMeta: (key, value) => tx('meta', 'readwrite', s => s.put(value, key)),
  delMeta: key => tx('meta', 'readwrite', s => s.delete(key)),

  async exportAll() {
    const data = { app: 'fitness-suivi', version: 1, exportedAt: new Date().toISOString() };
    for (const name of ['machines', 'programs', 'sessions']) data[name] = await this.all(name);
    data.settings = (await this.getMeta('settings')) || {};
    return data;
  },

  async importAll(data) {
    if (!data || data.app !== 'fitness-suivi') throw new Error('Fichier non reconnu');
    const d = await open();
    await new Promise((resolve, reject) => {
      const t = d.transaction(STORES, 'readwrite');
      for (const name of ['machines', 'programs', 'sessions']) {
        const s = t.objectStore(name);
        s.clear();
        for (const item of data[name] || []) s.put(item);
      }
      const m = t.objectStore('meta');
      m.clear();
      if (data.settings) m.put(data.settings, 'settings');
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  },
};
