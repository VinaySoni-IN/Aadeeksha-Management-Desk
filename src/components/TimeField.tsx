import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock3 } from 'lucide-react'
import { DEFAULT_CLOCK, FIVE_MINUTES, HOURS, formatClock, readClock } from '../lib/clock'
import type { Clock, Meridiem } from '../lib/clock'

type Stage = 'hour' | 'minute'

/** The clock is a draft until Set time is pressed; dismissing it never changes a saved time. */
function ClockPicker({ initial, minutes, onCancel, onSave }: { initial: Clock; minutes: readonly number[]; onCancel: () => void; onSave: (time: Clock) => void }) {
  const [draft, setDraft] = useState(initial)
  const [stage, setStage] = useState<Stage>('hour')
  const dialog = useRef<HTMLDivElement>(null)
  const minuteControl = useRef<HTMLButtonElement>(null)
  const titleId = 'time-picker-title'
  const values: readonly number[] = stage === 'hour' ? HOURS : minutes
  const active = stage === 'hour' ? draft.hour : draft.minute
  const angle = (stage === 'hour' ? active % 12 / 12 : active / 60) * Math.PI * 2
  const x = 120 + 78 * Math.sin(angle)
  const y = 120 - 78 * Math.cos(angle)

  useEffect(() => {
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }, [])

  return createPortal(
    <div data-modal className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/75 px-4 py-4 backdrop-blur-sm" onClick={onCancel}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="my-auto w-full max-w-[340px] rounded-[30px] border border-white/15 bg-[#10264b] p-5 text-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel() }
          if (event.key === 'Tab') {
            const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
            const first = buttons[0], last = buttons[buttons.length - 1]
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
          }
        }}
      >
        <h3 id={titleId} className="text-sm font-semibold uppercase tracking-[0.16em] text-white/65">Select time</h3>
        <div className="mt-3 flex items-center justify-center gap-1 tabular-nums">
          <button type="button" aria-label="Choose hour" aria-pressed={stage === 'hour'} onClick={() => setStage('hour')} className={`rounded-xl px-3 py-1 text-4xl font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${stage === 'hour' ? 'bg-white/15 text-white' : 'text-white/65'}`}>{draft.hour}</button>
          <span className="text-3xl font-bold text-white/60">:</span>
          <button ref={minuteControl} type="button" aria-label="Choose minute" aria-pressed={stage === 'minute'} onClick={() => setStage('minute')} className={`rounded-xl px-3 py-1 text-4xl font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${stage === 'minute' ? 'bg-white/15 text-white' : 'text-white/65'}`}>{String(draft.minute).padStart(2, '0')}</button>
          <div role="group" aria-label="AM or PM" className="ml-2 flex flex-col gap-1">
            {(['AM', 'PM'] as Meridiem[]).map((meridiem) => <button key={meridiem} type="button" aria-pressed={draft.meridiem === meridiem} onClick={() => setDraft((current) => ({ ...current, meridiem }))} className={`rounded-lg px-2 py-1 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${draft.meridiem === meridiem ? 'bg-emerald-300 text-[#10264b]' : 'text-white/65'}`}>{meridiem}</button>)}
          </div>
        </div>
        <p aria-live="polite" className="mt-3 text-center text-xs text-white/65">{stage === 'hour' ? 'Choose an hour' : 'Choose minutes · 1 = 05, 2 = 10'}</p>
        <div role="group" aria-label={stage === 'hour' ? 'Hours on clock' : 'Minutes on clock'} className="relative mx-auto mt-2 h-[240px] w-[240px] rounded-full bg-white/10">
          <svg aria-hidden="true" viewBox="0 0 240 240" className="pointer-events-none absolute inset-0 h-full w-full">
            <line x1="120" y1="120" x2={x} y2={y} stroke="#6ee7b7" strokeWidth="2" />
            <circle cx="120" cy="120" r="4" fill="#6ee7b7" />
          </svg>
          {values.map((number) => {
            const point = (stage === 'hour' ? number % 12 / 12 : number / 60) * Math.PI * 2
            const selected = number === active
            return <button key={number} type="button" aria-label={`${stage === 'hour' ? 'Hour' : 'Minute'} ${stage === 'hour' ? number : String(number).padStart(2, '0')}`} aria-pressed={selected} onClick={() => { setDraft((current) => ({ ...current, [stage]: number })); if (stage === 'hour') { setStage('minute'); minuteControl.current?.focus() } }} style={{ left: `${120 + 78 * Math.sin(point)}px`, top: `${120 - 78 * Math.cos(point)}px` }} className={`absolute grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${selected ? 'bg-emerald-300 text-[#10264b]' : 'text-white hover:bg-white/15'}`}>{stage === 'hour' ? number : (number === 0 ? 12 : number / 5)}</button>
          })}
        </div>
        {stage === 'minute' && !minutes.includes(draft.minute) && <p className="mt-2 text-center text-xs text-white/65">Existing minute {String(draft.minute).padStart(2, '0')} stays unless you choose another.</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="h-11 rounded-full px-5 text-sm font-semibold text-white/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">Cancel</button>
          <button type="button" onClick={() => onSave(draft)} className="h-11 rounded-full bg-emerald-300 px-6 text-sm font-bold text-[#10264b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">Set time</button>
        </div>
      </div>
    </div>, document.body,
  )
}

/** A 12-hour clock picker that stores the same "6:30 PM" label the rest of the app uses. */
export default function TimeField({ id = 'bf-time', label = 'Class time', value, onChange, minutes = FIVE_MINUTES }: { id?: string; label?: string; value: string; onChange: (next: string) => void; minutes?: readonly number[] }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); trigger.current?.focus() }
  const current = readClock(value) ?? DEFAULT_CLOCK
  return <>
    <button ref={trigger} id={id} type="button" aria-label={`${label}, ${formatClock(current)}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="flex h-12 w-full items-center justify-between rounded-2xl border border-white/15 bg-black/35 px-4 text-left text-[16px] font-semibold tabular-nums text-white outline-none focus-visible:border-white/60 focus-visible:ring-2 focus-visible:ring-white/40">
      <span>{formatClock(current)}</span><Clock3 aria-hidden="true" size={20} className="text-white/80" />
    </button>
    {open && <ClockPicker initial={current} minutes={minutes} onCancel={close} onSave={(next) => { onChange(formatClock(next)); close() }} />}
  </>
}
