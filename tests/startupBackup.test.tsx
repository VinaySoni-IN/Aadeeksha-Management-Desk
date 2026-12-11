import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { dataKeyFor } from '../src/lib/auth'
import { seedJson } from '../src/lib/store'
import { fakeBackupFor, fakeCloud, seedFakeBackup } from './fakeCloud'

const teacher = { id: 't1', name: 'Priya Sharma', email: 'priya@example.com' }
const key = dataKeyFor(teacher.id)

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('coachdesk:teacher', JSON.stringify(teacher))
  localStorage.setItem(key, seedJson(true, 'Local centre'))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })
const backupCalls = (rpc: ReturnType<typeof vi.spyOn>) => rpc.mock.calls.filter(([name]) => ['save_my_backup', 'read_my_backup', 'push_state'].includes(String(name)))

describe('manual cloud backup remains separate from emergency snapshots', () => {
  it('does not upload, read, overwrite the manual cloud copy, or open its menu on startup, including StrictMode replay', async () => {
    const cloud = { marker: 'newer cloud copy' }
    seedFakeBackup(teacher.id, cloud)
    const rpc = vi.spyOn(fakeCloud, 'rpc')
    vi.useFakeTimers()
    render(<StrictMode><App /></StrictMode>)
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(screen.queryByRole('dialog', { name: 'Backup and restore' })).toBeNull()
    expect(backupCalls(rpc)).toEqual([])
    expect(fakeBackupFor(teacher.id)).toEqual(cloud)
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Local centre')
  })

  it('uploads and verifies only on request, then leaves the manual panel open beyond five seconds', async () => {
    seedFakeBackup(teacher.id, { marker: 'old cloud copy' })
    const rpc = vi.spyOn(fakeCloud, 'rpc')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Backup and restore' }))
    expect(backupCalls(rpc)).toEqual([])
    fireEvent.click(screen.getByRole('menuitem', { name: /Upload Backup/ }))
    expect((await screen.findAllByText(/Backup uploaded and verified/)).length).toBeGreaterThan(0)
    expect((fakeBackupFor(teacher.id) as { state: { centre: string } }).state.centre).toBe('Local centre')
    expect(rpc.mock.calls.filter(([name]) => name === 'save_my_backup')).toHaveLength(1)
    expect(rpc.mock.calls.filter(([name]) => name === 'read_my_backup')).toHaveLength(1)
    vi.useFakeTimers()
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    expect(screen.getByRole('dialog', { name: 'Backup and restore' })).toBeTruthy()
  })

  it('keeps the manual panel open and prevents closing while an upload is in progress', async () => {
    const original = fakeCloud.rpc
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    vi.spyOn(fakeCloud, 'rpc').mockImplementation(async (name, args) => {
      if (name === 'save_my_backup') await gate
      return original(name, args)
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Backup and restore' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Upload Backup/ }))
    expect(screen.getByText(/Uploading and verifying/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Close backup menu' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Close backup menu' }))
    expect(screen.getByRole('dialog', { name: 'Backup and restore' })).toBeTruthy()
    await act(async () => { release(); await gate })
    expect((await screen.findAllByText(/Backup uploaded and verified/)).length).toBeGreaterThan(0)
  })

  it('shows verification failures and retains the panel when a manual upload cannot be verified', async () => {
    const original = fakeCloud.rpc
    vi.spyOn(fakeCloud, 'rpc').mockImplementation((name, args) => name === 'read_my_backup'
      ? Promise.resolve({ data: [{ doc: { damaged: true } }], error: null }) : original(name, args))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Backup and restore' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Upload Backup/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be verified/i)
    expect(screen.getByRole('dialog', { name: 'Backup and restore' })).toBeTruthy()
    expect(screen.queryByText(/Backup uploaded and verified/)).toBeNull()
  })

  it('keeps local data and offers retry if a manual upload fails', async () => {
    const original = fakeCloud.rpc
    vi.spyOn(fakeCloud, 'rpc').mockImplementation((name, args) => name === 'save_my_backup'
      ? Promise.resolve({ data: null, error: { message: 'Network failure' } }) : original(name, args))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Backup and restore' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Upload Backup/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/network failure/i)
    await waitFor(() => expect(screen.getByRole('menuitem', { name: /Upload Backup/ }).hasAttribute('disabled')).toBe(false))
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Local centre')
    expect(fakeBackupFor(teacher.id)).toBeNull()
  })
})
