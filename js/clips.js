// ==========================================================================
// clips.js – die fünf gespeicherten Clips (nur für dich, im Browser)
//
// Kein Server, keine Datenbank: die Clips liegen in IndexedDB. Gespeichert
// wird die Aufnahme des Replays (Lage aller Gelenke + Spielkamera, 20 s bei
// 30 Bildern pro Sekunde) und ein kleines Vorschaubild.
// Höchstens 5 Clips; ist alles voll, muss einer ersetzt werden.
// ==========================================================================

const DB_NAME = 'steezers.clips';
const STORE = 'clips';
const VERSION = 1;

export const MAX_CLIPS = 5;

let dbPromise = null;
let memory = null;   // Ersatz, wenn der Browser kein IndexedDB erlaubt

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no-idb')); return; }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('at', 'at');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('idb-failed'));
  }).catch(() => { memory = memory || new Map(); return null; });
  return dbPromise;
}

function run(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let out;
    try { out = fn(store); } catch (err) { reject(err); return; }
    tx.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
    tx.onerror = () => reject(tx.error || new Error('idb-tx'));
  });
}

/** Alle Clips, neueste zuerst */
export async function listClips() {
  const db = await openDb();
  if (!db) return [...(memory ? memory.values() : [])].sort((a, b) => b.at - a.at);
  const all = await run(db, 'readonly', (store) => store.getAll());
  return (all || []).sort((a, b) => b.at - a.at);
}

export async function countClips() {
  return (await listClips()).length;
}

/**
 * Clip speichern. `replaceId` ersetzt einen vorhandenen Clip.
 * Rückgabe: { ok: true, clip } oder { ok: false, full: true, clips }
 */
export async function saveClip(clip, replaceId = null) {
  const all = await listClips();
  if (!replaceId && all.length >= MAX_CLIPS) return { ok: false, full: true, clips: all };
  const record = {
    id: replaceId || `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    dur: clip.dur || 0,
    stride: clip.stride,
    framesN: clip.framesN,
    frames: clip.frames,
    thumb: clip.thumb || '',
    score: clip.score || 0,
  };
  const db = await openDb();
  if (!db) { memory = memory || new Map(); memory.set(record.id, record); return { ok: true, clip: record }; }
  await run(db, 'readwrite', (store) => store.put(record));
  return { ok: true, clip: record };
}

export async function getClip(id) {
  const db = await openDb();
  if (!db) return (memory && memory.get(id)) || null;
  return (await run(db, 'readonly', (store) => store.get(id))) || null;
}

export async function deleteClip(id) {
  const db = await openDb();
  if (!db) { if (memory) memory.delete(id); return true; }
  await run(db, 'readwrite', (store) => store.delete(id));
  return true;
}
