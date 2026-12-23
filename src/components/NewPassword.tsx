import { useState } from 'react'
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react'
import { MIN_PASSWORD } from '../lib/auth'
import { cloudMessage } from '../lib/cloud'
import { cancelRecovery, finishRecovery } from '../lib/recovery'

/** Shown when the app is opened from a password-reset email. */
export default function NewPassword({ onDone, onCancel }: { onDone: () => void; onCancel: (signedOut: boolean) => void }) {
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      await finishRecovery(pw)
      onDone()
    } catch (x) {
      setErr(cloudMessage(x, 'Something went wrong. Try again.'))
      setBusy(false)
    }
  }

  return (
    <div className="relative grid min-h-dvh place-items-center px-4 py-10">
      <form onSubmit={submit} aria-label="Choose a new password" className="glass glass-deep relative z-10 w-full max-w-sm rounded-[36px] p-6">
        <div className="relative z-10">
          <h1 className="text-center text-[18px] font-semibold">Choose a new password</h1>
          <p className="mb-5 mt-1.5 text-center text-[13px] leading-snug text-white/70">You will be signed out on every device, then sign in with the new password.</p>
          <label htmlFor="np-pw" className="mb-1.5 block text-[12px] font-medium uppercase tracking-wider text-white/70">New password</label>
          <div className="relative mb-4">
            <input id="np-pw" type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" placeholder={`At least ${MIN_PASSWORD} characters`}
              className="w-full rounded-2xl border border-white/15 bg-white/8 px-4 py-3.5 pr-12 text-[16px] outline-none placeholder:text-white/35 focus:border-white/45" />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full text-white/75">{show ? <EyeOff size={19} /> : <Eye size={19} />}</button>
          </div>
          {err && <p role="alert" className="mb-3 rounded-2xl bg-absent/15 px-4 py-2.5 text-[13.5px] text-[#ff9aa8] ring-1 ring-absent/40">{err}</p>}
          <button type="submit" disabled={busy} className="lens glass-btn flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-60">
            {busy ? <Loader2 size={19} className="animate-spin" /> : <KeyRound size={19} />} Save new password
          </button>
          <button type="button" disabled={busy} onClick={() => { void cancelRecovery().then(onCancel) }} className="mt-3 w-full text-center text-[13px] font-medium text-white/70">Cancel</button>
        </div>
      </form>
    </div>
  )
}
