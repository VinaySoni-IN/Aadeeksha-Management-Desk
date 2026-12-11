import { readFileSync } from 'node:fs'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AuthScreen from '../src/components/AuthScreen'

afterEach(cleanup)

describe('Onboarding banner', () => {
  it('uses the full wide banner centered and uncropped on teacher sign-in', () => {
    render(<AuthScreen onAuth={vi.fn()} />)
    const form = screen.getByRole('form', { name: 'Teacher sign in' })
    const banner = form.querySelector('img')!
    expect(banner.getAttribute('src')).toContain('onboarding-banner-v1.png')
    expect(banner.getAttribute('width')).toBe('2536')
    expect(banner.getAttribute('height')).toBe('563')
    expect(banner.className).toContain('mx-auto')
    expect(banner.className).toContain('object-contain')
    expect(banner.className).toContain('rounded-xl')
    expect(banner.className).not.toMatch(/shadow|object-cover/)
    expect(screen.getByRole('heading', { name: 'Aadeeksha' })).toBeTruthy()
    expect(form.textContent).toContain('recovery always requires your confirmation')
    expect(form.textContent).not.toContain('On startup, a backup')
  })

  it('uses the same full banner on the student access screen without changing the launcher icon', () => {
    const html = readFileSync('student-hub/index.html', 'utf8')
    const css = readFileSync('student-hub/styles.css', 'utf8')
    expect(html).toContain('class="onboarding-banner" src="../onboarding-banner-v1.png" width="2536" height="563"')
    expect(html).toContain('../student-apple-touch-icon-v21.png')
    expect(css).toMatch(/\.locked-card > \.onboarding-banner \{[^}]*margin: 0 auto 16px;[^}]*border-radius: 12px;[^}]*object-fit: contain;[^}]*object-position: center;/)
    expect(readFileSync('public/sw.js', 'utf8')).toContain("'./onboarding-banner-v1.png'")
    const png = readFileSync('public/onboarding-banner-v1.png')
    expect(png.readUInt32BE(0)).toBe(0x89504e47)
    expect(png.readUInt32BE(16)).toBe(2536)
    expect(png.readUInt32BE(20)).toBe(563)
  })
})
