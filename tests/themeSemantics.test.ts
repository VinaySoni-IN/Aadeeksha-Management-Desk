import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')

function luminance(hex: string) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const linear = rgb.map((n) => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]
}

describe('Semantic status and gradient colours', () => {
  it('uses green for present/success and red for absent while keeping gold as a brand colour', () => {
    const css = read('src/index.css')
    expect(css).toContain('--color-present: #5ef2b0')
    expect(css).toContain('--color-absent: #ff5d73')
    expect(css).toContain('--color-gold: #f6c65c')
    const deck = read('src/components/SwipeDeck.tsx')
    expect(deck).toMatch(/border-present[^\n]*text-present/)
    expect(deck).toMatch(/border-absent[^\n]*text-absent/)
    expect(deck).toContain('var(--color-present)')
    expect(read('src/components/Lists.tsx')).not.toContain('rgba(232,184,74,.55)')
    expect(read('src/components/FeesPage.tsx')).not.toContain('rgba(232,184,74,.30)')
  })

  it('uses a green-led rainbow gradient with readable dark button text and reduced motion', () => {
    const css = read('src/index.css')
    const rule = css.match(/\.gradient-live \{([^}]*)\}/)?.[1] ?? ''
    const gradient = rule.match(/linear-gradient\(([^;]+)\)/)?.[1] ?? ''
    const colours = gradient.match(/#[0-9a-f]{6}/gi) ?? []
    expect(new Set(colours).size).toBeGreaterThanOrEqual(7)
    expect(colours[0]).toBe('#5ef2b0')
    expect(colours.at(-1)).toBe('#5ef2b0') // continuous animated loop
    expect(colours.filter((c) => {
      const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16)
      return g > r && g > b
    }).length).toBeGreaterThanOrEqual(4)
    for (const colour of colours) {
      for (const text of ['#071533', '#0a1533']) {
        expect((luminance(colour) + .05) / (luminance(text) + .05), `${text} on ${colour}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    expect(css).toMatch(/prefers-reduced-motion[\s\S]{0,120}\.gradient-live/)
    expect(css).toMatch(/\.gradient-live:disabled\s*\{[^}]*animation-play-state:\s*paused/)
  })

  it('keeps Student Hub live and join states green, without changing its red broadcast dot', () => {
    const css = read('student-hub/styles.css')
    expect(css).toContain('--present: #5ef2b0')
    expect(css).toContain('--live: #ff5d73')
    expect(css).toMatch(/\.sync-label\.is-live\s*\{[^}]*rgba\(94,242,176/)
    expect(css).toMatch(/\.join-btn\.is-live\s*\{[^}]*rgba\(94,242,176/)
    expect(css).toMatch(/\.meeting-progress-fill\s*\{[^}]*var\(--present\)/)
  })
})
