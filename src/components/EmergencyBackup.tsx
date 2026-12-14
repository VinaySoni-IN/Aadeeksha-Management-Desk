import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, ShieldAlert } from 'lucide-react'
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
export function StartupSnapshot({ onStart, onClose, onRecovery }: { onStart: () => Promise<{ local: boolean; cloud: boolean; skipped?: boolean; unchanged?: boolean }>; onClose: () => void; onRecovery: () => void }) {
  const [seconds, setSeconds] = useState(5)
  const [leaving, setLeaving] = useState(false)
  const closed = useRef(false)
  const [phase, setPhase] = useState<'waiting' | 'saving' | 'done'>('waiting')
  const [result, setResult] = useState<{ local: boolean; cloud: boolean; skipped?: boolean; unchanged?: boolean } | null>(null)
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
  const complete = phase === 'done' && !!result?.local && !!result.cloud
  const warning = phase === 'done' && !complete && !result?.skipped
  // Keep warnings and empty-workspace messages visible. Only a fully verified success closes itself.
  useEffect(() => {
    if (!complete) return
    const exit = window.setTimeout(() => setLeaving(true), 2100)
    const close = window.setTimeout(() => {
      if (!closed.current) { closed.current = true; callbacks.current.onClose() }
    }, 2400)
    return () => { clearTimeout(exit); clearTimeout(close) }
  }, [complete])
  const closeDialog = () => {
    if (!closed.current) { closed.current = true; onClose() }
  }
  const title = phase === 'waiting' ? 'Preparing backup' : phase === 'saving' ? 'Checking backup' : result?.skipped ? 'Nothing to back up' : complete ? (result?.unchanged ? 'Up to date' : 'Backup complete') : 'Backup incomplete'
  const detail = phase === 'waiting' ? `Starts in ${seconds} seconds` : phase === 'saving' ? 'Please wait…' : result?.skipped ? 'Your existing backups are safe.' : complete ? (result?.unchanged ? 'No changes since your last backup.' : 'Saved on device and cloud.') : result?.local ? 'Device saved · Cloud unverified' : result?.cloud ? 'Cloud saved · Device unavailable' : 'Device unavailable · Cloud unverified'
  const explanation = phase === 'waiting'
    ? 'A new snapshot is saved only when data changes. Nothing is restored automatically.'
    : phase === 'saving'
      ? 'Checking for changes and verifying your backup copies.'
      : result?.skipped
        ? 'Empty workspaces are not backed up.'
        : complete
          ? 'View saved snapshots in Emergency recovery.'
          : result?.local
            ? 'Check your connection. The cloud copy can be retried next startup.'
            : result?.cloud
              ? 'Check device storage and try again next startup.'
              : 'Check your connection and device storage, then try again next startup.'
  return createPortal(<div data-modal className={`snapshot-backdrop fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 ${leaving ? 'snapshot-leaving' : ''}`}>
    <div ref={dialog} onKeyDown={(e) => trapDialog(e, closeDialog)} role="dialog" aria-modal="true" aria-labelledby="snapshot-title" className="snapshot-card w-full max-w-sm rounded-3xl border border-white/15 px-4 py-4 text-white">
      <div className="snapshot-summary flex items-center gap-3 text-left">
        <div className={`snapshot-emblem relative grid h-[72px] w-[72px] shrink-0 place-items-center ${complete ? 'snapshot-complete' : ''}`} aria-hidden="true">
          <svg viewBox="0 0 100 100" className={`absolute inset-0 h-full w-full ${phase === 'saving' ? 'snapshot-spinner' : ''}`}>
            <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="4" />
            <circle key={phase} cx="50" cy="50" r="42" pathLength="100" fill="none" stroke={warning ? '#fbbf24' : '#6ee7b7'} strokeWidth="4" strokeLinecap="round" transform="rotate(-90 50 50)" className={phase === 'waiting' ? 'snapshot-countdown-ring' : phase === 'saving' ? 'snapshot-spinner-ring' : complete ? 'snapshot-done-ring' : ''} />
          </svg>
          {phase === 'waiting' && <span className="relative text-xl font-semibold tabular-nums text-white">{seconds}</span>}
          {complete && <>
            <Check size={28} strokeWidth={2.5} className="snapshot-success-mark relative text-emerald-300" />
            <svg viewBox="0 0 164 128" className="snapshot-burst" fill="none" stroke="#a7f3d0" strokeWidth="2.5" strokeLinecap="round">
              <g className="snapshot-burst-left">
                <line x1="5" y1="40" x2="13" y2="45" />
                <line x1="2" y1="64" x2="12" y2="64" />
                <line x1="5" y1="88" x2="13" y2="83" />
              </g>
              <g className="snapshot-burst-right">
                <line x1="151" y1="45" x2="159" y2="40" />
                <line x1="152" y1="64" x2="162" y2="64" />
                <line x1="151" y1="83" x2="159" y2="88" />
              </g>
            </svg>
          </>}
          {(warning || result?.skipped) && <AlertTriangle size={25} className={warning ? 'relative text-amber-300' : 'relative text-white/60'} />}
        </div>
        <div className="snapshot-divider h-12 w-px shrink-0 bg-white/20" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 id="snapshot-title" className="text-base font-semibold leading-snug tracking-tight">{title}</h2>
          <p role="status" className="mt-1 text-sm leading-snug text-white/70">{detail}</p>
          <p className="mt-1.5 text-xs leading-snug text-white/70">{explanation}</p>
        </div>
      </div>
      {phase === 'waiting' && <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={closeDialog} className="min-h-11 rounded-full bg-red-600 px-2 py-2 text-sm font-semibold text-white">Stop backup</button><button type="button" onClick={onRecovery} className="min-h-11 rounded-full border border-white/25 px-2 py-2 text-sm font-semibold leading-tight">Emergency recovery</button></div>}
      {phase === 'saving' && <button type="button" onClick={closeDialog} className="mt-4 min-h-11 w-full rounded-full bg-white/15 px-3 py-2 text-sm font-semibold">Continue in background</button>}
      {phase === 'done' && <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={closeDialog} className="min-h-11 rounded-full bg-white/15 px-2 py-2 text-sm font-semibold">Close</button><button type="button" onClick={onRecovery} className="min-h-11 rounded-full border border-white/25 px-2 py-2 text-sm font-semibold leading-tight">Emergency recovery</button></div>}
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
