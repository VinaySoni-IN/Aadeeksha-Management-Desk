import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import AuthScreen from '../src/components/AuthScreen'
import { sanitizeState } from '../src/lib/ledger'
import { parseBackup, downloadBackup } from '../src/lib/backup'
import { seedJson } from '../src/lib/store'
import { dataKeyFor } from '../src/lib/auth'
import { DEFAULT_CENTRE } from '../src/lib/wa'
import { buildFeeWorkbook } from '../src/lib/report'
import { makeState } from './helpers'

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8')

describe('App renamed to "Aadeeksha" (RN)', () => {
  it('RN-01 the installable app (PWA) shows the new name everywhere it can: manifest, page title, iOS home-screen title', () => {
    const m = JSON.parse(read('public/manifest.webmanifest'))
    expect(m.name).toBe('Aadeeksha \u2014 Attendance Manager'); expect(m.short_name).toBe('Aadeeksha')
    const html = read('index.html')
    expect(html).toMatch(/<title>Aadeeksha \u2014 Attendance Manager<\/title>/)
    expect(html).toMatch(/apple-mobile-web-app-title" content="Aadeeksha"/)
  })
  it('RN-02 the install identity is unchanged, so people who already installed it keep the same app (and its data)', () => {
    const m = JSON.parse(read('public/manifest.webmanifest'))
    expect(m.id).toBe('./'); expect(m.start_url).toBe('./'); expect(m.scope).toBe('./')
  })
  it('RN-03 the service worker uses a new cache name and never caches teacher-specific Supabase responses', () => {
    const sw = read('public/sw.js')
    expect(sw).toMatch(/const VERSION = 'aadeeksha-v34'/)
    expect(sw).toMatch(/url\.origin !== self\.location\.origin\) return/)
  })
  it('RN-04 no user-facing "Coaching Desk" or "Coaching Sathi" is left in the app (only the internal upgrade constants and storage keys)', () => {
    for (const f of ['index.html', 'public/manifest.webmanifest', 'public/sw.js', 'src/components/AuthScreen.tsx', 'src/components/SettingsSheet.tsx', 'src/components/ReportSheet.tsx', 'src/components/InvoiceSheet.tsx', 'src/lib/report.ts']) {
      expect(read(f), f).not.toMatch(/Coaching Desk|coaching-desk|Coaching Sathi|coaching-sathi/i)
    }
  })
  it('RN-05 the sign-in screen shows the new name', () => {
    render(<AuthScreen onAuth={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Aadeeksha' })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Coaching Desk/)
  })
  it('RN-06 existing data is safe: storage keys are unchanged, so nobody is signed out and nothing disappears', () => {
    expect(dataKeyFor('t1')).toBe('coachdesk:data:t1')
    const auth = read('src/lib/auth.ts')
    expect(auth).toMatch(/'coachdesk:accounts'/); expect(auth).toMatch(/'coachdesk:session'/)
  })
})

describe('Default centre name (DC)', () => {
  it('DC-01 new accounts start with the Aadeeksha Coaching Classes default', () => {
    expect(DEFAULT_CENTRE).toBe('Aadeeksha Coaching Classes')
    expect(JSON.parse(seedJson(true, ''))).toMatchObject({ centre: 'Aadeeksha Coaching Classes' })
  })
  it('DC-02 an existing account still on an old default is upgraded; a centre name the teacher chose is never touched', () => {
    const raw = (centre: unknown) => ({ v: 3, batches: [], marks: {}, locked: {}, centre })
    for (const old of ['Coaching Desk', 'Coaching Sathi']) expect(sanitizeState(raw(old))!.state.centre, old).toBe('Aadeeksha Coaching Classes')
    for (const own of ['Bright Minds Academy', 'My Coaching Desk Centre', 'coaching desk', 'Desk', 'Aadeeksha (Morning batch)']) expect(sanitizeState(raw(own))!.state.centre, own).toBe(own)
    expect(sanitizeState(raw(undefined))!.state.centre).toBe('Aadeeksha Coaching Classes')
  })
  it('DC-03 invoices and Excel exports fall back to the new name when no centre is set', async () => {
    const s = makeState({ centre: '' })
    const { wb, XLSX } = await buildFeeWorkbook(s, { name: 'T' }, 'neet', { type: 'month', mk: '2026-11' })
    expect(XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Summary'], { header: 1 })[0][0]).toBe('Aadeeksha Coaching Classes')
  })
})

describe('Backups after the rename (BK)', () => {
  it('BK-01 new backups are labelled and named "aadeeksha"', () => {
    const names: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
    let blob: Blob | null = null
    ;(URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b) => { blob = b; return 'blob:x' }
    ;(URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {}
    downloadBackup({ name: 'P', email: 'priya@gmail.com' }, makeState())
    expect(names[0]).toMatch(/^aadeeksha-priya-\d{4}-\d{2}-\d{2}\.json$/)
    expect(blob).not.toBeNull()
  })
  it('BK-02 backups made BEFORE the rename still restore, whatever label they carry (the app label is not checked)', () => {
    for (const app of ['coaching-desk', 'coaching-sathi']) {
      const old = JSON.stringify({ app, version: 2, data: JSON.parse(JSON.stringify(makeState({ centre: 'Coaching Sathi' }))) })
      const p = parseBackup(old)
      expect(p.students).toBe(2)
      expect(JSON.parse(p.json).centre).toBe('Aadeeksha Coaching Classes')    // the untouched old default is upgraded on the way in
    }
  })
})
