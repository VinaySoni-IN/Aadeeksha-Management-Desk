import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import AuthScreen from '../src/components/AuthScreen'
import { BatchForm } from '../src/components/ManageSheets'

afterEach(() => cleanup())

describe('Sign-in and calendar controls', () => {
  it('keeps the sign-in logo image without the box-shaped drop shadow', () => {
    render(<AuthScreen onAuth={vi.fn()} />)
    const logo = screen.getByRole('form', { name: 'Teacher sign in' }).querySelector('img')
    expect(logo).not.toBeNull()
    expect(logo?.getAttribute('src')).toContain('onboarding-banner-v1.png')
    expect(logo?.className).toContain('object-contain')
    expect(logo?.className).toContain('mx-auto')
    expect(logo?.className).not.toMatch(/shadow/)
  })

  it('keeps the native month input functional and updates the calculated end month', () => {
    render(<BatchForm target={{ batch: null }} defaultFee={200000} currentFee={200000} paidMonths={[]}
      onClose={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} />)
    const start = screen.getByLabelText('Starts in') as HTMLInputElement
    expect(start.type).toBe('month')
    fireEvent.change(start, { target: { value: '2027-06' } })
    expect(start.value).toBe('2027-06')
    expect((screen.getByLabelText('Ends in') as HTMLInputElement).value).toContain('May 2028')
  })

  it('opens the clock inside the batch sheet without submitting or closing it', () => {
    const onSave = vi.fn(), onClose = vi.fn()
    render(<BatchForm target={{ batch: null }} defaultFee={200000} currentFee={200000} paidMonths={[]}
      onClose={onClose} onSave={onSave} onDelete={vi.fn()} />)
    const trigger = screen.getByRole('button', { name: /^Class time,/ })
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: 'Hour 6' }))
    fireEvent.click(screen.getByRole('button', { name: 'Minute 10' }))
    fireEvent.click(screen.getByRole('button', { name: 'Set time' }))
    expect(trigger.textContent).toContain('6:10 PM')
    expect(onClose).not.toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('applies the inset calendar artwork to native date and month controls, not ordinary inputs', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toContain('input[type="date"]::-webkit-calendar-picker-indicator')
    expect(css).toContain('input[type="month"]::-webkit-calendar-picker-indicator')
    expect(css).toMatch(/input\[type="date"\],[\s\S]*?background-image: url\("data:image\/svg\+xml,/)
    expect(css).toContain('background-position: right 16px center')
    expect(css).toMatch(/::-webkit-calendar-picker-indicator \{[^}]*opacity: 0;[^}]*cursor: pointer;/)
    // The source control remains a native month field, not a decorative, non-functional overlay.
    const forms = readFileSync('src/components/ManageSheets.tsx', 'utf8')
    expect(forms).toMatch(/id="bf-start" type="month"/)
  })
})
