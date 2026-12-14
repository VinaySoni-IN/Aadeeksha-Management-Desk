import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { StartupSnapshot } from '../src/components/EmergencyBackup'
import { dataKeyFor } from '../src/lib/auth'
import { buildEnvelope } from '../src/lib/cloudBackup'
import { createEmergencySnapshot, listEmergencySnapshots, recoverySummary, sameSnapshotContent } from '../src/lib/emergencyBackup'
import { clearLocalSnapshots, readLocalSnapshots } from '../src/lib/emergencyStore'
import { seedJson } from '../src/lib/store'
import { fakeBackupFor, fakeCloud, seedFakeBackup, seedFakeUser, setFakeSession } from './fakeCloud'
import { readFileSync } from 'node:fs'

const teacher = { id: 't1', name: 'Priya', email: 'priya@example.com' }
const key = dataKeyFor(teacher.id)
beforeEach(() => { localStorage.clear(); localStorage.setItem('coachdesk:teacher', JSON.stringify(teacher)) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('emergency snapshots', () => {
  it('keeps only six local and cloud snapshots, without touching the separate manual backup', async () => {
    const manual = { marker: 'manual backup' }
    seedFakeBackup(teacher.id, manual)
    for (let i = 1; i <= 7; i++) {
      const json = seedJson(true, `Centre ${i}`)
      localStorage.setItem(key, json)
      expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: true, unchanged: false })
    }
    const local = await readLocalSnapshots(teacher.id)
    expect(local).toHaveLength(6)
    expect(local.map((slot) => slot.doc.state.centre)).toEqual(['Centre 7', 'Centre 6', 'Centre 5', 'Centre 4', 'Centre 3', 'Centre 2'])
    const result = await listEmergencySnapshots(teacher)
    expect(result.localOk && result.cloudOk).toBe(true)
    expect(result.slots).toHaveLength(6)
    expect(result.slots.every((slot) => slot.local && slot.cloud)).toBe(true)
    expect((await recoverySummary(teacher, result.slots[0])).state.centre).toBe('Centre 7')
    expect(fakeBackupFor(teacher.id)).toEqual(manual)
    expect(await readLocalSnapshots('different-teacher')).toEqual([])
  })

  it('does not consume slots when content is unchanged across repeated starts', async () => {
    const json = seedJson(true, 'Same workspace')
    localStorage.setItem(key, json)
    expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: true, unchanged: false })
    const first = (await readLocalSnapshots(teacher.id))[0]
    const rpc = vi.spyOn(fakeCloud, 'rpc')
    for (let i = 0; i < 8; i++) expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: true, unchanged: true })
    const local = await readLocalSnapshots(teacher.id)
    expect(local).toHaveLength(1)
    expect(local[0].id).toBe(first.id)
    expect((await listEmergencySnapshots(teacher)).slots).toHaveLength(1)
    expect(rpc.mock.calls.filter(([name]) => name === 'save_my_emergency_snapshot_if_changed')).toHaveLength(0)
  })

  it('includes teacher settings in change detection but ignores unrelated storage', async () => {
    const json = seedJson(true, 'Settings centre')
    localStorage.setItem(key, json)
    await createEmergencySnapshot(teacher, JSON.parse(json))
    localStorage.setItem('coachdesk:pref:another:theme', 'blue')
    expect((await createEmergencySnapshot(teacher, JSON.parse(json))).unchanged).toBe(true)
    localStorage.setItem('coachdesk:pref:t1:theme', 'gold')
    expect((await createEmergencySnapshot(teacher, JSON.parse(json))).unchanged).toBe(false)
    expect((await listEmergencySnapshots(teacher)).slots).toHaveLength(2)
  })

  it('retries an offline cloud copy on the next start without making duplicate local slots', async () => {
    const json = seedJson(true, 'Offline retry')
    localStorage.setItem(key, json)
    const rpc = fakeCloud.rpc
    const spy = vi.spyOn(fakeCloud, 'rpc').mockImplementation((name, args) => name === 'save_my_emergency_snapshot_if_changed'
      ? Promise.resolve({ data: null, error: { message: 'offline' } }) : rpc(name, args))
    expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: false, unchanged: false })
    const first = (await readLocalSnapshots(teacher.id))[0]
    spy.mockRestore()
    expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: true, unchanged: false })
    expect((await readLocalSnapshots(teacher.id)).map((slot) => slot.id)).toEqual([first.id])
    expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: true, unchanged: true })
    expect((await listEmergencySnapshots(teacher)).slots).toHaveLength(1)
  })

  it('reuses an existing identical cloud snapshot on a fresh device', async () => {
    const json = seedJson(true, 'Shared centre')
    localStorage.setItem(key, json)
    await createEmergencySnapshot(teacher, JSON.parse(json))
    const first = (await readLocalSnapshots(teacher.id))[0]
    await clearLocalSnapshots(teacher.id)
    expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: true, unchanged: false })
    expect((await readLocalSnapshots(teacher.id))[0].id).toBe(first.id)
    const result = await listEmergencySnapshots(teacher)
    expect(result.slots).toHaveLength(1)
    expect(result.slots[0].local && result.slots[0].cloud).toBe(true)
  })

  it('does not rotate the cloud when an unchanged device has an older snapshot than another device', async () => {
    const local = seedJson(true, 'Device A')
    localStorage.setItem(key, local)
    await createEmergencySnapshot(teacher, JSON.parse(local))
    const other = seedJson(true, 'Device B')
    localStorage.setItem(key, other)
    const doc = buildEnvelope(teacher, JSON.parse(other))
    const saved = await fakeCloud.rpc('save_my_emergency_snapshot_if_changed', { p_id: crypto.randomUUID(), p_doc: doc })
    expect(saved.error).toBeNull()
    localStorage.setItem(key, local)
    const rpc = vi.spyOn(fakeCloud, 'rpc')
    expect(await createEmergencySnapshot(teacher, JSON.parse(local))).toEqual({ local: true, cloud: true, unchanged: true })
    expect(rpc.mock.calls.filter(([name]) => name === 'save_my_emergency_snapshot_if_changed')).toHaveLength(0)
    expect((await listEmergencySnapshots(teacher)).slots).toHaveLength(2)
  })

  it('ignores metadata and object-key order but detects actual changes', () => {
    const json = seedJson(true, 'Stable centre')
    localStorage.setItem(key, json)
    const a = buildEnvelope(teacher, JSON.parse(json))
    const b = structuredClone(a)
    b.savedAt = '2001-01-01T00:00:00.000Z'
    b.clientId = 'another-device'
    b.state = Object.fromEntries(Object.entries(b.state).reverse()) as typeof b.state
    expect(sameSnapshotContent(a, b)).toBe(true)
    b.state.centre = 'Changed centre'
    expect(sameSnapshotContent(a, b)).toBe(false)
  })

  it('does not fill extra slots when identical starts happen together', async () => {
    const json = seedJson(true, 'Concurrent centre')
    localStorage.setItem(key, json)
    const results = await Promise.all(Array.from({ length: 4 }, () => createEmergencySnapshot(teacher, JSON.parse(json))))
    expect(results.every((result) => result.local && result.cloud)).toBe(true)
    expect(await readLocalSnapshots(teacher.id)).toHaveLength(1)
    expect((await listEmergencySnapshots(teacher)).slots).toHaveLength(1)
  })

  it('recovers a cloud-only snapshot on a new device without first overwriting current data', async () => {
    const source = seedJson(true, 'Cloud source')
    localStorage.setItem(key, source)
    await createEmergencySnapshot(teacher, JSON.parse(source))
    await clearLocalSnapshots(teacher.id)
    const current = seedJson(true, 'New device')
    localStorage.setItem(key, current)
    const list = await listEmergencySnapshots(teacher)
    expect(list.slots).toHaveLength(1)
    expect(list.slots[0].local).toBe(false)
    expect(list.slots[0].cloud).toBe(true)
    expect((await recoverySummary(teacher, list.slots[0])).state.centre).toBe('Cloud source')
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('New device')
  })

  it('automatically creates a snapshot without ever restoring earlier data', async () => {
    const old = seedJson(true, 'Older workspace')
    localStorage.setItem(key, old)
    await createEmergencySnapshot(teacher, JSON.parse(old))
    const current = seedJson(true, 'Current workspace')
    localStorage.setItem(key, current)
    render(<App />)
    expect(await screen.findByText(/Saved on device and cloud/, {}, { timeout: 8000 })).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Current workspace')
    expect((await listEmergencySnapshots(teacher)).slots).toHaveLength(2)
  }, 10000)

  it('does not rotate good snapshots when a fresh device has an empty workspace', async () => {
    const populated = seedJson(true, 'Existing centre')
    localStorage.setItem(key, populated)
    await createEmergencySnapshot(teacher, JSON.parse(populated))
    const empty = seedJson(false, '')
    localStorage.setItem(key, empty)
    expect(await createEmergencySnapshot(teacher, JSON.parse(populated))).toEqual({ local: false, cloud: false, skipped: true })
    expect((await listEmergencySnapshots(teacher)).slots).toHaveLength(1)
  })

  it('keeps a local copy and reports cloud unavailability without changing current data', async () => {
    const json = seedJson(true, 'Offline centre')
    localStorage.setItem(key, json)
    const rpc = fakeCloud.rpc
    vi.spyOn(fakeCloud, 'rpc').mockImplementation((name, args) => name === 'save_my_emergency_snapshot_if_changed' || name === 'list_my_emergency_snapshots'
      ? Promise.resolve({ data: null, error: { message: 'offline' } }) : rpc(name, args))
    expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: false, unchanged: false })
    const list = await listEmergencySnapshots(teacher)
    expect(list.cloudOk).toBe(false)
    expect(list.slots).toHaveLength(1)
    expect(list.slots[0].local).toBe(true)
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Offline centre')
  })

  it('never reads or writes another signed-in teacher’s cloud snapshots', async () => {
    const json = seedJson(true, 'Teacher one')
    localStorage.setItem(key, json)
    expect((await createEmergencySnapshot(teacher, JSON.parse(json))).cloud).toBe(true)
    const second = seedFakeUser('second@example.test', 'password', 'Second')
    setFakeSession(second.id)
    const other = { id: second.id, name: second.name, email: second.email }
    expect((await listEmergencySnapshots(other)).slots).toHaveLength(0)
    expect((await listEmergencySnapshots(teacher)).cloudOk).toBe(false)
    expect((await createEmergencySnapshot(teacher, JSON.parse(json))).cloud).toBe(false)
  })

  it('the migration scopes every cloud operation to the authenticated account and limits the ring to six', () => {
    const sql = readFileSync('supabase/migrations/20261211040000_emergency_snapshots.sql', 'utf8')
    expect(sql).toContain('enable row level security')
    expect(sql).toContain('revoke all on public.emergency_snapshots from public, anon, authenticated')
    expect(sql).toContain('references auth.users(id) on delete cascade')
    expect(sql).toContain('slot between 1 and 6')
    expect(sql).toContain('pg_advisory_xact_lock')
    expect(sql).toContain('s.user_id = auth.uid()')
    expect(sql).not.toMatch(/service_role/i)
  })

  it('the change-detection migration locks per account and compares only recoverable content', () => {
    const sql = readFileSync('supabase/migrations/20261211050000_emergency_snapshot_changes.sql', 'utf8')
    expect(sql).toContain('pg_advisory_xact_lock')
    expect(sql).toContain("latest.doc->'state' = p_doc->'state'")
    expect(sql).toContain("latest.doc->'settings' = p_doc->'settings'")
    expect(sql).toContain('revoke all on function public.save_my_emergency_snapshot_if_changed(uuid, jsonb) from public, anon, authenticated')
    expect(sql).not.toMatch(/service_role/i)
  })

  it('stops the snapshot when the red button is pressed before five seconds', async () => {
    vi.useFakeTimers()
    const start = vi.fn().mockResolvedValue({ local: true, cloud: true }), close = vi.fn()
    const view = render(<StrictMode><StartupSnapshot onStart={start} onClose={close} onRecovery={vi.fn()} /></StrictMode>)
    await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
    expect(start).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Stop backup' }))
    expect(close).toHaveBeenCalledOnce()
    view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(start).not.toHaveBeenCalled()
  })

  it('starts exactly one backup after five seconds even under StrictMode, never recovery', async () => {
    vi.useFakeTimers()
    const start = vi.fn().mockResolvedValue({ local: true, cloud: true }), recovery = vi.fn()
    render(<StrictMode><StartupSnapshot onStart={start} onClose={vi.fn()} onRecovery={recovery} /></StrictMode>)
    await act(async () => { await vi.advanceTimersByTimeAsync(4999) })
    expect(start).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(start).toHaveBeenCalledOnce()
    expect(recovery).not.toHaveBeenCalled()
    expect(screen.getByText(/Saved on device and cloud/)).toBeTruthy()
  })

  it('shows a completion tick only after both backups succeed; partial failures remain warnings', async () => {
    vi.useFakeTimers()
    let finish!: (value: { local: boolean; cloud: boolean; unchanged?: boolean }) => void
    const pending = new Promise<{ local: boolean; cloud: boolean; unchanged?: boolean }>((resolve) => { finish = resolve })
    const view = render(<StartupSnapshot onStart={() => pending} onClose={vi.fn()} onRecovery={vi.fn()} />)
    expect(screen.getByText('Preparing backup')).toBeTruthy()
    expect(screen.getByText('Starts in 5 seconds')).toBeTruthy()
    expect(screen.getByText('A new snapshot is saved only when data changes. Nothing is restored automatically.')).toBeTruthy()
    const summary = document.querySelector('.snapshot-summary')!
    expect(summary.querySelector('.snapshot-emblem')).toBeTruthy()
    expect(summary.querySelector('.snapshot-divider[aria-hidden=true]')).toBeTruthy()
    expect(summary.querySelector('#snapshot-title')?.textContent).toBe('Preparing backup')
    expect(document.querySelector('.snapshot-success-mark')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByText('Checking backup')).toBeTruthy()
    expect(screen.getByText('Checking for changes and verifying your backup copies.')).toBeTruthy()
    expect(document.querySelector('.snapshot-success-mark')).toBeNull()
    await act(async () => { finish({ local: true, cloud: false }); await pending })
    expect(screen.getByText('Backup incomplete')).toBeTruthy()
    expect(screen.getByText('Device saved · Cloud unverified')).toBeTruthy()
    expect(screen.getByText('Check your connection. The cloud copy can be retried next startup.')).toBeTruthy()
    expect(document.querySelector('.snapshot-success-mark')).toBeNull()
    view.unmount()
    render(<StartupSnapshot onStart={async () => ({ local: true, cloud: true, unchanged: true })} onClose={vi.fn()} onRecovery={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByText('Up to date')).toBeTruthy()
    expect(screen.getByText('No changes since your last backup.')).toBeTruthy()
    expect(screen.getByText('View saved snapshots in Emergency recovery.')).toBeTruthy()
    expect(document.querySelector('.snapshot-success-mark')).toBeTruthy()
  })

  it('shows a three-line burst on each side and closes only after verified completion', async () => {
    vi.useFakeTimers()
    let finish!: (value: { local: boolean; cloud: boolean }) => void
    const pending = new Promise<{ local: boolean; cloud: boolean }>((resolve) => { finish = resolve })
    const close = vi.fn(), recovery = vi.fn()
    render(<StrictMode><StartupSnapshot onStart={() => pending} onClose={close} onRecovery={recovery} /></StrictMode>)
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(screen.getByText('Checking backup')).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
    await act(async () => { finish({ local: true, cloud: true }); await pending })
    expect(document.querySelectorAll('.snapshot-burst-left line')).toHaveLength(3)
    expect(document.querySelectorAll('.snapshot-burst-right line')).toHaveLength(3)
    expect(document.querySelector('.snapshot-glow')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(2099) })
    expect(close).not.toHaveBeenCalled()
    expect(document.querySelector('.snapshot-leaving')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(document.querySelector('.snapshot-leaving')).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(close).toHaveBeenCalledOnce()
    expect(recovery).not.toHaveBeenCalled()
  })

  it.each([
    { local: true, cloud: false, label: 'Backup incomplete' },
    { local: false, cloud: false, skipped: true, label: 'Nothing to back up' },
  ])('keeps $label visible rather than closing automatically', async ({ label, ...result }) => {
    vi.useFakeTimers()
    const close = vi.fn()
    render(<StartupSnapshot onStart={async () => result} onClose={close} onRecovery={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByText(label)).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(close).not.toHaveBeenCalled()
    expect(screen.getByText(label)).toBeTruthy()
  })

  it.each([
    { local: false, cloud: true, message: 'Check device storage and try again next startup.' },
    { local: false, cloud: false, message: 'Check your connection and device storage, then try again next startup.' },
    { local: false, cloud: false, skipped: true, message: 'Empty workspaces are not backed up.' },
  ])('explains the result and next step: $message', async ({ message, ...result }) => {
    vi.useFakeTimers()
    const close = vi.fn()
    render(<StartupSnapshot onStart={async () => result} onClose={close} onRecovery={vi.fn()} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByText(message)).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(close).not.toHaveBeenCalled()
  })

  it('cleans up the success timer if the dialog closes or recovery is selected', async () => {
    vi.useFakeTimers()
    const close = vi.fn(), recovery = vi.fn()
    const view = render(<StartupSnapshot onStart={async () => ({ local: true, cloud: true })} onClose={close} onRecovery={recovery} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(close).toHaveBeenCalledOnce()
    view.unmount()
    const next = render(<StartupSnapshot onStart={async () => ({ local: true, cloud: true })} onClose={close} onRecovery={recovery} />)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    fireEvent.click(screen.getByRole('button', { name: 'Emergency recovery' }))
    next.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(recovery).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })

  it('provides reduced-motion alternatives for the progress, burst and exit', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.snapshot-countdown-ring[\s\S]*?\.snapshot-burst-left[\s\S]*?animation: none/)
  })

  it('only replaces current local data after explicitly selecting and confirming a snapshot', async () => {
    const original = seedJson(true, 'Snapshot centre')
    localStorage.setItem(key, original)
    await createEmergencySnapshot(teacher, JSON.parse(original))
    localStorage.setItem(key, seedJson(true, 'Current centre'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Emergency recovery' }))
    const dialog = await screen.findByRole('dialog', { name: 'Emergency recovery' })
    await waitFor(() => expect(within(dialog).getAllByText(/Empty Slot/)).toHaveLength(5))
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Current centre')
    fireEvent.click(within(dialog).getByRole('button', { name: /Slot 1/ }))
    const confirm = await screen.findByRole('alertdialog')
    expect(confirm.textContent).toMatch(/replaces.*currently on this device/i)
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Current centre')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Go back' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Current centre')
    fireEvent.click(screen.getByRole('button', { name: 'Backup and restore' }))
    fireEvent.click(screen.getByRole('button', { name: 'Emergency recovery' }))
    const reopened = await screen.findByRole('dialog', { name: 'Emergency recovery' })
    const entry = await within(reopened).findByRole('button', { name: /Slot 1/ })
    fireEvent.click(entry)
    const confirmed = await screen.findByRole('alertdialog')
    fireEvent.click(within(confirmed).getByRole('button', { name: 'Yes, overwrite' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Snapshot centre'))
  })
})
