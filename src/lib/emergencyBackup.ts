import { buildEnvelope, canonical, parseEnvelope, verifiedUserId } from './cloudBackup'
import type { CloudBackupEnvelope, CloudBackupSummary } from './cloudBackup'
import { sb } from './cloud'
import type { Teacher } from './auth'
import type { State } from './store'
import { readLocalSnapshots, reconcileLocalSnapshot, saveLocalSnapshotIfChanged } from './emergencyStore'
import type { EmergencySnapshot } from './emergencyStore'

export interface RecoverySlot { id: string; savedAt: string; doc?: EmergencySnapshot['doc']; local: boolean; cloud: boolean }

/** Only recoverable content counts as a change; timestamps and client ids do not. */
export function sameSnapshotContent(a: CloudBackupEnvelope, b: CloudBackupEnvelope): boolean {
  try {
    if (!a || !b || a.teacherId !== b.teacherId || a.app !== b.app || a.kind !== b.kind) return false
    const content = (doc: CloudBackupEnvelope) => JSON.parse(JSON.stringify({ state: doc.state, settings: doc.settings }))
    return canonical(content(a)) === canonical(content(b))
  } catch { return false }
}

/** Each location compares its latest snapshot independently. Missing cloud copies are retried. */
export async function createEmergencySnapshot(teacher: Teacher, state: State): Promise<{ local: boolean; cloud: boolean; skipped?: boolean; unchanged?: boolean }> {
  const doc = buildEnvelope(teacher, state)
  const current = doc.state
  // Protect existing recovery history from blank newly signed-in devices.
  if (!current.batches.length && !current.txns.length && !current.adjustments.length && !current.charges.length && !Object.keys(current.marks).length) return { local: false, cloud: false, skipped: true }
  const snapshot: EmergencySnapshot = { id: crypto.randomUUID(), savedAt: doc.savedAt, doc }
  const localSave = saveLocalSnapshotIfChanged(teacher.id, snapshot, sameSnapshotContent)
  const cloud = (async () => {
    // If this unchanged device snapshot still exists in the cloud, reuse it even when another
    // device has written a newer snapshot. This avoids rotating history on a stale device.
    const localCopy = await localSave.catch(() => null)
    await verifiedUserId(teacher)
    if (localCopy && !localCopy.created) {
      const existing = await sb().rpc('read_my_emergency_snapshot', { p_id: localCopy.snapshot.id })
      if (existing.error || !Array.isArray(existing.data)) throw new Error('Cloud snapshot verification failed.')
      if (existing.data[0]) {
        parseEnvelope(existing.data[0].doc, teacher.id, existing.data[0].saved_at)
        if (!sameSnapshotContent(existing.data[0].doc, doc)) throw new Error('Cloud snapshot could not be verified.')
        return { id: localCopy.snapshot.id, created: false }
      }
    }
    const saved = await sb().rpc('save_my_emergency_snapshot_if_changed', { p_id: localCopy?.snapshot.id ?? snapshot.id, p_doc: doc })
    if (saved.error || !Array.isArray(saved.data) || !saved.data[0]) throw new Error('Cloud snapshot could not be saved.')
    const row = saved.data[0] as { snapshot_id?: unknown; created?: unknown }
    if (typeof row.snapshot_id !== 'string' || typeof row.created !== 'boolean') throw new Error('Cloud snapshot response is invalid.')
    const readback = await sb().rpc('read_my_emergency_snapshot', { p_id: row.snapshot_id })
    if (readback.error || !Array.isArray(readback.data) || !readback.data[0]) throw new Error('Cloud snapshot verification failed.')
    const match = readback.data[0]
    parseEnvelope(match.doc, teacher.id, match.saved_at)
    if (!sameSnapshotContent(match.doc, doc)) throw new Error('Cloud snapshot could not be verified.')
    return { id: row.snapshot_id, created: row.created }
  })()
  const [localResult, cloudResult] = await Promise.allSettled([localSave, cloud])
  let local = localResult.status === 'fulfilled'
  const cloudOk = cloudResult.status === 'fulfilled'
  // If the same content already existed on another device, use its id locally as well.
  if (localResult.status === 'fulfilled' && cloudResult.status === 'fulfilled') {
    try { await reconcileLocalSnapshot(teacher.id, localResult.value.snapshot.id, cloudResult.value.id) }
    catch { local = false }
  }
  return {
    local,
    cloud: cloudOk,
    unchanged: local && cloudOk && localResult.status === 'fulfilled' && cloudResult.status === 'fulfilled' && !localResult.value.created && !cloudResult.value.created,
  }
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
