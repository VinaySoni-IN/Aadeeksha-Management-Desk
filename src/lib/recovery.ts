/* The second half of "Forgot your password?": the emailed link comes back to the app as
   `#access_token=…&refresh_token=…&type=recovery`, or `#error_code=…` when it is old or already used.
   The tokens are held in memory only and used once, when the new password is saved. */
import { MIN_PASSWORD, signOut } from './auth'
import { cloudMessage, sb } from './cloud'

interface Tokens { access_token: string; refresh_token: string }

let tokens: Tokens | null = null
let failed = false
/** True once the link's session replaced whatever session this browser had. */
let applied = false

export const LINK_EXPIRED = 'That reset link has expired or was already used. Tap “Forgot your password?” to get a new one.'

/** Runs before the first render, so the tokens leave the address bar and history straight away. */
export function captureRecovery(): void {
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const access = hash.get('access_token'), refresh = hash.get('refresh_token')
  tokens = hash.get('type') === 'recovery' && access && refresh ? { access_token: access, refresh_token: refresh } : null
  failed = !tokens && hash.has('error_code')
  applied = false
  if (!access && !failed) return
  try { window.history.replaceState({}, '', window.location.pathname + window.location.search) } catch { /* history blocked */ }
}

export const recoveryPending = () => tokens !== null
export const recoveryFailed = () => failed

/** Saves the new password, then signs out everywhere: whoever knew the old one loses access too. */
export async function finishRecovery(password: string): Promise<void> {
  if (password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`)
  if (!tokens) throw new Error(LINK_EXPIRED)
  if (!applied) {
    const { error } = await sb().auth.setSession(tokens)
    if (error) throw new Error(/fetch|network/i.test(error.message) ? cloudMessage(error) : LINK_EXPIRED)
    applied = true
  }
  const { error } = await sb().auth.updateUser({ password })
  if (error) throw new Error(cloudMessage(error))
  await signOut()
  tokens = null
}

/** Leaves without changing the password. A session opened by the link must not stay behind. */
export async function cancelRecovery(): Promise<boolean> {
  tokens = null
  if (!applied) return false
  await signOut()
  return true
}
