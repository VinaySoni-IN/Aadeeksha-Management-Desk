import { buildEnvelope, canonical, parseEnvelope, verifiedUserId } from './cloudBackup'
import type { CloudBackupSummary } from './cloudBackup'
import { sb } from './cloud'
import type { Teacher } from './auth'
import type { State } from './store'
import { readLocalSnapshots, saveLocalSnapshot } from './emergencyStore'
import type { EmergencySnapshot } from './emergencyStore'

export interface RecoverySlot { id: string; savedAt: string; doc?: EmergencySnapshot['doc']; local: boolean; cloud: boolean }

/** A snapshot is saved independently in both places; failures are reported, never treated as success. */
export async function createEmergencySnapshot(teacher: Teacher, state: State): Promise<{ local: boolean; cloud: boolean; skipped?: boolean }> {
  const doc = buildEnvelope(teacher, state)
  // Check the actual persisted snapshot, not a potentially stale in-memory state.
  // Never rotate valuable snapshots with a blank, freshly signed-in device.
  const current = doc.state
  if (!current.batches.length && !current.txns.length && !current.adjustments.length && !current.charges.length && !Object.keys(current.marks).length) return { local: false, cloud: false, skipped: true }
  const snapshot: EmergencySnapshot = { id: crypto.randomUUID(), savedAt: doc.savedAt, doc }
  const cloud = (async () => {
    await verifiedUserId(teacher)
    const saved = await sb().rpc('save_my_emergency_snapshot', { p_id: snapshot.id, p_doc: doc })
    if (saved.error) throw saved.error
    const readback = await sb().rpc('read_my_emergency_snapshot', { p_id: snapshot.id })
    if (readback.error || !Array.isArray(readback.data)) throw new Error('Cloud snapshot verification failed.')
    const match = readback.data[0]
    if (!match) throw new Error('Cloud snapshot could not be verified.')
    parseEnvelope(match.doc, teacher.id, match.saved_at)
    if (canonical(JSON.parse(JSON.stringify(match.doc))) !== canonical(JSON.parse(JSON.stringify(doc)))) throw new Error('Cloud snapshot could not be verified.')
  })()
  const [localResult, cloudResult] = await Promise.allSettled([saveLocalSnapshot(teacher.id, snapshot), cloud])
  return { local: localResult.status === 'fulfilled', cloud: cloudResult.status === 'fulfilled' }
}

/** List six newest distinct snapshots. A failed source is explicitly reported, never called empty. */
export async function listEmergencySnapshots(teacher: Teacher): Promise<{ slots: RecoverySlot[]; localOk: boolean; cloudOk: boolean }> {
  const cloud = (async () => {
    await verifiedUserId(teacher)
    const result = await sb().rpc('list_my_emergency_snapshots')
    if (result.error || !Array.isArray(result.data)) throw new Error('Cloud recovery is unavailable.')
    return result.data.map((row: { snapshot_id: string; saved_at: string }) => ({ id: row.snapshot_id, savedAt: row.saved_at }))
  })()
  const [local, remote] = await Promise.allSettled([readLocalSnapshots(teacher.id), cloud])
  const byId = new Map<string, RecoverySlot>()
  function add(rows: Array<{ id: string; savedAt: string; doc?: EmergencySnapshot['doc'] }>, source: 'local' | 'cloud') {
    for (const row of rows) {
      try {
        if (!row || typeof row.id !== 'string' || typeof row.savedAt !== 'string' || !Number.isFinite(Date.parse(row.savedAt))) continue
        if (source === 'local') parseEnvelope(row.doc, teacher.id, row.savedAt)
        const current = byId.get(row.id)
        if (current) current[source] = true
        else byId.set(row.id, { ...row, local: source === 'local', cloud: source === 'cloud' })
      } catch { /* Do not offer damaged or other accounts' snapshots for restore. */ }
    }
  }
  if (local.status === 'fulfilled') add(local.value, 'local')
  if (remote.status === 'fulfilled') add(remote.value, 'cloud')
  return { slots: [...byId.values()].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt)).slice(0, 6), localOk: local.status === 'fulfilled', cloudOk: remote.status === 'fulfilled' }
}

/** Parsing does not restore anything. Only an explicit confirmed UI action calls applyCloudBackupLocally. */
export async function recoverySummary(teacher: Teacher, slot: RecoverySlot): Promise<CloudBackupSummary> {
  if (slot.doc) return parseEnvelope(slot.doc, teacher.id, slot.savedAt)
  if (!slot.cloud) throw new Error('This snapshot is unavailable.')
  await verifiedUserId(teacher)
  const result = await sb().rpc('read_my_emergency_snapshot', { p_id: slot.id })
  if (result.error || !Array.isArray(result.data) || !result.data[0]) throw new Error('Could not read this cloud snapshot. Try again.')
  return parseEnvelope(result.data[0].doc, teacher.id, result.data[0].saved_at)
}
