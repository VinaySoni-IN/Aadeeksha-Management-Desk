import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import type { RecoverySlot } from '../lib/emergencyBackup'

function trapDialog(event: KeyboardEvent<HTMLDivElement>, onClose: () => void) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
  if (event.key !== 'Tab') return
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const first = buttons[0], last = buttons[buttons.length - 1]
  if (!first || !last) { event.preventDefault(); return }
  if (event.shiftKey && (document.activeElement === first || !event.currentTarget.contains(document.activeElement))) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && (document.activeElement === last || !event.currentTarget.contains(document.activeElement))) { event.preventDefault(); first.focus() }
}

/** The countdown only creates a snapshot. It never starts recovery. */
export function StartupSnapshot({ onStart, onClose, onRecovery }: { onStart: () => Promise<{ local: boolean; cloud: boolean; skipped?: boolean }>; onClose: () => void; onRecovery: () => void }) {
  const [seconds, setSeconds] = useState(5)
  const [phase, setPhase] = useState<'waiting' | 'saving' | 'done'>('waiting')
  const [result, setResult] = useState<{ local: boolean; cloud: boolean; skipped?: boolean } | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onStart, onClose })
  useEffect(() => { callbacks.current = { onStart, onClose } }, [onStart, onClose])
  useEffect(() => {
    let alive = true
    const interval = window.setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000)
    const timer = window.setTimeout(() => {
      clearInterval(interval)
      setPhase('saving')
      void callbacks.current.onStart().then((r) => {
        if (!alive) return
        setResult(r); setPhase('done')
      }).catch(() => { if (alive) { setResult({ local: false, cloud: false }); setPhase('done') } })
    }, 5000)
    return () => { alive = false; clearInterval(interval); clearTimeout(timer) }
  }, [])
  useEffect(() => { dialog.current?.querySelector<HTMLButtonElement>('button')?.focus() }, [phase])
  return createPortal(<div data-modal className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
    <div ref={dialog} onKeyDown={(e) => trapDialog(e, onClose)} role="dialog" aria-modal="true" aria-labelledby="snapshot-title" className="w-full max-w-sm rounded-[30px] border border-white/15 bg-[#10264b] p-6 text-center text-white shadow-2xl">
      <ShieldCheck size={32} className="mx-auto text-emerald-300" />
      <h2 id="snapshot-title" className="mt-3 text-xl font-semibold">Emergency snapshot</h2>
      {phase === 'waiting' && <><p aria-live="polite" className="mt-2 text-sm text-white/75">Creating a backup in {seconds} seconds. No data will be restored.</p><button type="button" onClick={onClose} className="mt-5 h-12 w-full rounded-full bg-red-600 px-5 font-semibold text-white">Stop backup</button><button type="button" onClick={onRecovery} className="mt-3 h-11 w-full rounded-full border border-white/25 font-semibold">Emergency recovery</button></>}
      {phase === 'saving' && <><p role="status" className="mt-4 text-sm text-white/75">Creating snapshot on this device and in the cloud…</p><button type="button" onClick={onClose} className="mt-5 h-12 w-full rounded-full bg-white/15 font-semibold">Continue in background</button></>}
      {phase === 'done' && <><p role="status" className="mt-4 text-sm text-white/80">{result?.skipped ? 'This workspace is empty, so no snapshot was created. Existing backups are safe.' : result?.local && result.cloud ? 'Snapshot saved on this device and in the cloud.' : result?.local ? 'Saved on this device. The cloud copy could not be verified.' : result?.cloud ? 'Verified in the cloud. The device copy could not be saved.' : 'Device backup failed and the cloud copy could not be verified.'}</p><button type="button" onClick={onClose} className="mt-5 h-12 w-full rounded-full bg-white/15 font-semibold">Close</button><button type="button" onClick={onRecovery} className="mt-3 h-11 w-full rounded-full border border-white/25 font-semibold">Emergency recovery</button></>}
    </div>
  </div>, document.body)
}

export function RecoveryMenu({ slots, loading, localOk, cloudOk, onClose, onSelect }: { slots: RecoverySlot[]; loading: boolean; localOk: boolean; cloudOk: boolean; onClose: () => void; onSelect: (slot: RecoverySlot) => void }) {
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => { dialog.current?.focus() }, [])
  return createPortal(<div data-modal className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/75 p-4" onClick={onClose}>
    <div ref={dialog} tabIndex={-1} onKeyDown={(e) => trapDialog(e, onClose)} role="dialog" aria-modal="true" aria-label="Emergency recovery" onClick={(e) => e.stopPropagation()} className="my-auto w-full max-w-md rounded-[30px] border border-white/15 bg-[#10264b] p-5 text-white shadow-2xl">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><ShieldAlert size={22} /> Emergency recovery</h2>
      <p className="mt-2 text-sm text-white/70">Choose a snapshot to review. Nothing is restored automatically.</p>
      {!loading && (!localOk || !cloudOk) && <p role="alert" className="mt-2 text-sm text-amber-200">{!localOk && !cloudOk ? 'Device and cloud snapshots are unavailable.' : !cloudOk ? 'Cloud snapshots are unavailable; showing device snapshots only.' : 'Device snapshots are unavailable; showing cloud snapshots only.'} Empty slots may not reflect the unavailable source.</p>}
      {loading ? <p role="status" className="mt-4">Loading snapshots…</p> : <ol className="mt-4 grid gap-2">{Array.from({ length: 6 }, (_, index) => {
        const slot = slots[index]
        return <li key={index}>{slot ? <button type="button" onClick={() => onSelect(slot)} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/8 px-4 py-3 text-left"><span><span className="block text-xs text-white/55">Slot {index + 1}</span><span className="text-sm font-semibold">{new Date(slot.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span></span><span className="text-xs text-white/60">{slot.local && slot.cloud ? 'Device + cloud' : slot.cloud ? 'Cloud' : 'Device'}</span></button> : <div className="rounded-2xl border border-white/10 px-4 py-3 text-sm text-white/45">Slot {index + 1} · Empty Slot</div>}</li>
      })}</ol>}
      <button type="button" onClick={onClose} className="mt-4 h-11 w-full rounded-full bg-white/15 font-semibold">Close</button>
    </div>
  </div>, document.body)
}
