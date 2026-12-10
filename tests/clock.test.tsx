import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { useState } from 'react'
import { DEFAULT_CLOCK, formatClock, parseClock } from '../src/lib/clock'
import TimeField from '../src/components/TimeField'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Class time parsing (CT)', () => {
  it('CT-01 reads every shape the app has ever stored', () => {
    expect(parseClock('6:00 PM')).toEqual({ hour: 6, minute: 0, meridiem: 'PM' })
    expect(parseClock('6:30 am')).toEqual({ hour: 6, minute: 30, meridiem: 'AM' })
    expect(parseClock('12:00 AM')).toEqual({ hour: 12, minute: 0, meridiem: 'AM' })
    expect(parseClock('12:30 PM')).toEqual({ hour: 12, minute: 30, meridiem: 'PM' })
    expect(parseClock('18:30')).toEqual({ hour: 6, minute: 30, meridiem: 'PM' })
    expect(parseClock('9 pm')).toEqual({ hour: 9, minute: 0, meridiem: 'PM' })
    expect(parseClock('7.30pm')).toEqual({ hour: 7, minute: 30, meridiem: 'PM' })
  })

  it('CT-02 snaps odd minutes to the nearest half hour instead of refusing the value', () => {
    expect(parseClock('5:10 PM')).toEqual({ hour: 5, minute: 0, meridiem: 'PM' })
    expect(parseClock('5:40 PM')).toEqual({ hour: 5, minute: 30, meridiem: 'PM' })
    expect(parseClock('5:50 PM')).toEqual({ hour: 6, minute: 0, meridiem: 'PM' })
  })

  it('CT-05 rounding up never produces an impossible hour', () => {
    expect(parseClock('11:50 AM')).toEqual({ hour: 12, minute: 0, meridiem: 'PM' })
    expect(parseClock('11:50 PM')).toEqual({ hour: 12, minute: 0, meridiem: 'AM' })
    expect(parseClock('12:50 PM')).toEqual({ hour: 1, minute: 0, meridiem: 'PM' })
    expect(parseClock('12:50 AM')).toEqual({ hour: 1, minute: 0, meridiem: 'AM' })
  })

  it('CT-03 unreadable values give null, so the picker shows its default', () => {
    for (const v of ['', '  ', '\u2014', 'evening', '13:00 PM', '99:99', null, undefined]) expect(parseClock(v as string)).toBeNull()
    expect(DEFAULT_CLOCK).toEqual({ hour: 5, minute: 0, meridiem: 'PM' })
  })

  it('CT-04 formatting always produces the label the rest of the app reads', () => {
    expect(formatClock({ hour: 6, minute: 0, meridiem: 'PM' })).toBe('6:00 PM')
    expect(formatClock({ hour: 6, minute: 30, meridiem: 'AM' })).toBe('6:30 AM')
    expect(formatClock({ hour: 12, minute: 0, meridiem: 'PM' })).toBe('12:00 PM')
    expect(formatClock({ hour: 0, minute: 30, meridiem: 'AM' })).toBe('12:30 AM')
  })
})

describe('Class time clock picker', () => {
  const Host = ({ initial = '', onOut }: { initial?: string; onOut: (v: string) => void }) => {
    const [v, setV] = useState(initial)
    return (<><TimeField value={v} onChange={(next) => { setV(next); onOut(next) }} /><output data-testid="shown">{v}</output></>)
  }
  const open = () => fireEvent.click(screen.getByRole('button', { name: /^Class time,/ }))

  it('opens a clock dial with the existing 12-hour value and half-hour batch options', () => {
    render(<Host initial="7:30 PM" onOut={() => {}} />)
    open()
    expect(screen.getByRole('dialog', { name: 'Select time' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hour 7' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'PM' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Choose minute' }))
    expect(screen.getAllByRole('button', { name: /^Minute / })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Minute 30' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('applies the picked hour, minute and meridiem only after confirmation', () => {
    const seen = vi.fn()
    render(<Host onOut={seen} />)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Hour 6' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose minute' }))
    fireEvent.click(screen.getByRole('button', { name: 'Minute 30' }))
    fireEvent.click(screen.getByRole('button', { name: 'AM' }))
    expect(seen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Set time' }))
    expect(screen.getByTestId('shown').textContent).toBe('6:30 AM')
    expect(seen).toHaveBeenCalledWith('6:30 AM')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Class time,/ }))
  })

  it('cancels changes on Cancel, Escape, or outside tap and restores focus', () => {
    const seen = vi.fn()
    render(<Host initial="7:30 PM" onOut={seen} />)
    const trigger = screen.getByRole('button', { name: /^Class time,/ })
    for (const how of ['Cancel', 'Escape', 'outside']) {
      trigger.focus(); fireEvent.click(trigger)
      fireEvent.click(screen.getByRole('button', { name: 'Hour 8' }))
      if (how === 'Cancel') fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      else if (how === 'Escape') fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
      else fireEvent.click(screen.getByRole('dialog').parentElement!)
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.activeElement).toBe(trigger)
    }
    expect(seen).not.toHaveBeenCalled()
    expect(screen.getByTestId('shown').textContent).toBe('7:30 PM')
  })

  it('keeps keyboard focus inside the open dialog', () => {
    render(<Host onOut={() => {}} />)
    open()
    const first = screen.getByRole('button', { name: 'Choose hour' })
    const last = screen.getByRole('button', { name: 'Set time' })
    first.focus(); fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
  })
})

describe('Schedule quarter-hour clock', () => {
  it('offers all four quarter hours and retains the chosen time through hour and AM/PM changes', async () => {
    const { QUARTER_MINUTES } = await import('../src/lib/clock')
    function Host() {
      const [value, setValue] = useState('11:15 AM')
      return <><TimeField id="schedule" value={value} onChange={setValue} minutes={QUARTER_MINUTES} /><output>{value}</output></>
    }
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /^Class time,/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Hour 12' }))
    expect(screen.getAllByRole('button', { name: /^Minute / }).map((o) => o.getAttribute('aria-label'))).toEqual(['Minute 00', 'Minute 15', 'Minute 30', 'Minute 45'])
    fireEvent.click(screen.getByRole('button', { name: 'Minute 45' }))
    fireEvent.click(screen.getByRole('button', { name: 'PM' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set time' }))
    expect(screen.getByText('12:45 PM', { selector: 'output' })).toBeTruthy()
  })

  it('preserves existing off-grid times while changing the hour and when reopening', async () => {
    const { QUARTER_MINUTES } = await import('../src/lib/clock')
    function Host() { const [value, setValue] = useState('9:07 AM'); return <TimeField value={value} onChange={setValue} minutes={QUARTER_MINUTES} /> }
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /^Class time, 9:07 AM/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Hour 10' }))
    expect(screen.getByText('Existing minute 07 stays unless you choose another.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Set time' }))
    expect(screen.getByRole('button', { name: /^Class time, 10:07 AM/ })).toBeTruthy()
  })
})
