import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from '../src/App'
import { requestPasswordReset, signIn, signUp } from '../src/lib/auth'
import { LINK_EXPIRED, captureRecovery } from '../src/lib/recovery'
import { fakeCloud, seedFakeUser } from './fakeCloud'

const open = (hash: string) => { window.history.replaceState({}, '', `/${hash}`); captureRecovery() }
const linkFor = (id: string) => `#access_token=access-${id}&expires_in=3600&refresh_token=r1&token_type=bearer&type=recovery`
const save = (pw: string) => {
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: pw } })
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }))
}

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); open('') })

describe('Password reset links (PR)', () => {
  it('PR-01 the email asks to come back to the public address, even from the Android app', async () => {
    const send = vi.spyOn(fakeCloud.auth, 'resetPasswordForEmail')
    vi.stubGlobal('location', new URL('https://localhost/'))
    await requestPasswordReset('priya@gmail.com')
    expect(send).toHaveBeenCalledWith('priya@gmail.com', { redirectTo: 'https://aadeeksha-management-desk.vercel.app/' })
  })

  it('PR-02 opening the link asks for a new password, which replaces the old one and signs out', async () => {
    const t = await signUp('Priya', 'priya@gmail.com', 'old-password')
    await fakeCloud.auth.signOut(); localStorage.clear()
    open(linkFor(t.id))
    expect(window.location.hash, 'tokens leave the address bar').toBe('')
    render(<App />)
    await screen.findByRole('form', { name: 'Choose a new password' })
    save('short')
    expect((await screen.findByRole('alert')).textContent).toMatch(/at least 8/)
    save('new-password')
    await screen.findByText('Password changed. Sign in with your new password.')
    expect((await fakeCloud.auth.getSession()).data.session).toBeNull()
    await expect(signIn('priya@gmail.com', 'old-password')).rejects.toThrow(/incorrect/)
    expect((await signIn('priya@gmail.com', 'new-password')).id).toBe(t.id)
  })

  it('PR-03 an expired link says so instead of silently showing the sign-in page', async () => {
    open('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid')
    expect(window.location.hash).toBe('')
    render(<App />)
    await screen.findByText(LINK_EXPIRED)
    expect(screen.queryByRole('form', { name: 'Choose a new password' })).toBeNull()
  })

  it('PR-04 a made-up token changes nothing, and Cancel returns to the app', async () => {
    seedFakeUser('v@gmail.com', 'kept-password')
    await fakeCloud.auth.signOut(); localStorage.clear()
    open(linkFor('nobody'))
    render(<App />)
    await screen.findByRole('form', { name: 'Choose a new password' })
    save('attacker-pass')
    expect((await screen.findByRole('alert')).textContent).toBe(LINK_EXPIRED)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Choose a new password' })).toBeNull())
    await expect(signIn('v@gmail.com', 'kept-password')).resolves.toBeTruthy()
  })
})
