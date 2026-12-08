import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitForElementToBeRemoved } from '@testing-library/react'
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

const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

describe('startup cloud backup', () => {
  it('replaces an existing cloud copy once, verifies it, and closes five seconds after success', async () => {
    seedFakeBackup(teacher.id, { marker: 'newer cloud copy' })
    const rpc = vi.spyOn(fakeCloud, 'rpc')
    render(<StrictMode><App /></StrictMode>)
    expect(await screen.findByText(/Backup verified/)).toBeTruthy()
    expect((fakeBackupFor(teacher.id) as {state: {centre: string}}).state.centre).toBe('Local centre')
    expect(rpc.mock.calls.filter(([name]) => name === 'save_my_backup')).toHaveLength(1)
    expect(rpc.mock.calls.filter(([name]) => name === 'read_my_backup')).toHaveLength(1)
    expect(screen.getByRole('dialog', { name: 'Backup and restore' })).toBeTruthy()
    const verifiedAt = Date.now()
    await waitForElementToBeRemoved(() => screen.queryByRole('dialog', { name: 'Backup and restore' }), { timeout: 7500 })
    expect(Date.now() - verifiedAt).toBeGreaterThanOrEqual(4800)
  }, 9000)

  it('does not close during an upload and keeps the panel open after a tap', async () => {
    const original = fakeCloud.rpc
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    vi.spyOn(fakeCloud, 'rpc').mockImplementation(async (name, args) => {
      if (name === 'save_my_backup') await gate
      return original(name, args)
    })
    vi.useFakeTimers()
    render(<App />)
    await tick(6000)
    expect(screen.getByText(/Uploading and verifying/)).toBeTruthy()
    fireEvent.pointerDown(screen.getByRole('dialog', { name: 'Backup and restore' }))
    await act(async () => { release(); await Promise.resolve() })
    await tick(10000)
    expect(screen.getByText(/Backup verified/)).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Backup and restore' })).toBeTruthy()
  })

  it('shows verification failures and does not close the panel', async () => {
    const original = fakeCloud.rpc
    vi.spyOn(fakeCloud, 'rpc').mockImplementation((name, args) => name === 'read_my_backup'
      ? Promise.resolve({ data: [{ doc: { damaged: true } }], error: null }) : original(name, args))
    vi.useFakeTimers()
    render(<App />)
    await tick(10000)
    expect(screen.getByRole('alert').textContent).toMatch(/could not be verified/i)
    expect(screen.queryByText(/Backup verified/)).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Backup and restore' })).toBeTruthy()
  })

  it('keeps local data and shows a retry option if the upload fails', async () => {
    const original = fakeCloud.rpc
    vi.spyOn(fakeCloud, 'rpc').mockImplementation((name, args) => name === 'save_my_backup'
      ? Promise.resolve({ data: null, error: { message: 'Network failure' } }) : original(name, args))
    vi.useFakeTimers()
    render(<App />)
    await tick(10000)
    expect(screen.getByRole('alert').textContent).toMatch(/network failure/i)
    expect(screen.getByRole('menuitem', { name: /Upload Backup/ }).hasAttribute('disabled')).toBe(false)
    expect(JSON.parse(localStorage.getItem(key)!).centre).toBe('Local centre')
    expect(fakeBackupFor(teacher.id)).toBeNull()
  })

})
