import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react'
import App from '../src/App'
import { dataKeyFor } from '../src/lib/auth'
import { seedJson } from '../src/lib/store'
import { fakeCloud, fakeBackupFor } from './fakeCloud'

const teacher = { id: 't1', name: 'Priya Sharma', email: 'priya@example.com' }
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('coachdesk:teacher', JSON.stringify(teacher))
  localStorage.setItem(dataKeyFor(teacher.id), seedJson(true, 'Bright Minds'))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('no automatic inactivity backup reminder', () => {
  it('ignores old absence metadata, makes no backup request, and leaves existing keys untouched on pagehide', async () => {
    const lastSeen = String(Date.now() - 48 * 3_600_000)
    localStorage.setItem('coachdesk:seen:t1', lastSeen)
    localStorage.setItem('coachdesk:nudged:t1', '123')
    const rpc = vi.spyOn(fakeCloud, 'rpc')
    vi.useFakeTimers()
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Stop backup' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(screen.queryByText(/You were away/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Back up now/i })).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Backup and restore' })).toBeNull()
    expect(rpc.mock.calls.filter(([name]) => ['save_my_backup', 'read_my_backup', 'push_state', 'save_my_emergency_snapshot'].includes(String(name)))).toEqual([])
    expect(fakeBackupFor(teacher.id)).toBeNull()
    fireEvent(window, new Event('pagehide'))
    expect(localStorage.getItem('coachdesk:seen:t1')).toBe(lastSeen)
    expect(localStorage.getItem('coachdesk:nudged:t1')).toBe('123')
  })
})
