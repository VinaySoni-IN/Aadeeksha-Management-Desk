/* Six local emergency snapshots, separate from the workspace and manual cloud backup. */
import type { CloudBackupEnvelope } from './cloudBackup'

export interface EmergencySnapshot { id: string; savedAt: string; doc: CloudBackupEnvelope }
const DB = 'aadeeksha-emergency-v1'
const STORE = 'teachers'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Local snapshot storage is unavailable.')); return }
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onerror = () => reject(req.error ?? new Error('Cannot open local snapshot storage.'))
    req.onblocked = () => reject(new Error('Local snapshot storage is blocked.'))
    req.onsuccess = () => resolve(req.result)
  })
}

export async function readLocalSnapshots(teacherId: string): Promise<EmergencySnapshot[]> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(teacherId)
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : [])
      req.onerror = () => reject(req.error ?? new Error('Cannot read local snapshots.'))
    })
  } finally { db.close() }
}

/** Compare and rotate atomically so concurrent tabs cannot fill identical slots. */
export async function saveLocalSnapshotIfChanged(teacherId: string, snapshot: EmergencySnapshot, equal: (a: CloudBackupEnvelope, b: CloudBackupEnvelope) => boolean): Promise<{ snapshot: EmergencySnapshot; created: boolean }> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const req = store.get(teacherId)
      let result = { snapshot, created: true }
      req.onsuccess = () => {
        const rows: EmergencySnapshot[] = Array.isArray(req.result) ? req.result : []
        if (rows[0] && equal(rows[0].doc, snapshot.doc)) result = { snapshot: rows[0], created: false }
        else store.put([snapshot, ...rows.filter((row) => row.id !== snapshot.id)].slice(0, 6), teacherId)
      }
      tx.oncomplete = () => resolve(result)
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Cannot save local snapshot.'))
    })
  } finally { db.close() }
}

/** The same content may already be in the cloud under a different id (another device). */
export async function reconcileLocalSnapshot(teacherId: string, localId: string, cloudId: string): Promise<void> {
  if (localId === cloudId) return
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const req = store.get(teacherId)
      req.onsuccess = () => {
        const rows: EmergencySnapshot[] = Array.isArray(req.result) ? req.result : []
        const local = rows.find((row) => row.id === localId)
        if (local) store.put(rows.filter((row) => row.id !== cloudId).map((row) => row.id === localId ? { ...row, id: cloudId } : row), teacherId)
      }
      tx.oncomplete = () => resolve()
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Cannot reconcile local snapshots.'))
    })
  } finally { db.close() }
}

export async function clearLocalSnapshots(teacherId: string): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(teacherId)
      tx.oncomplete = () => resolve()
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Cannot remove local snapshots.'))
    })
  } finally { db.close() }
}
