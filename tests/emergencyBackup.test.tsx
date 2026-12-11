import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { StartupSnapshot } from '../src/components/EmergencyBackup'
import { dataKeyFor } from '../src/lib/auth'
import { createEmergencySnapshot, listEmergencySnapshots, recoverySummary } from '../src/lib/emergencyBackup'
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
      expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: true })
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
    expect(await screen.findByText(/Snapshot saved on this device and in the cloud/, {}, { timeout: 8000 })).toBeTruthy()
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
    vi.spyOn(fakeCloud, 'rpc').mockImplementation((name, args) => name === 'save_my_emergency_snapshot' || name === 'list_my_emergency_snapshots'
      ? Promise.resolve({ data: null, error: { message: 'offline' } }) : rpc(name, args))
    expect(await createEmergencySnapshot(teacher, JSON.parse(json))).toEqual({ local: true, cloud: false })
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
    expect(screen.getByText(/Snapshot saved on this device and in the cloud/)).toBeTruthy()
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
