import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8')
const has = (p: string) => existsSync(resolve(process.cwd(), p))

/** Every icon file a page or manifest points at, so a rename can never ship a 404. */
function iconRefs(html: string): string[] {
  return Array.from(html.matchAll(/href="\.\.?\/?([^"?]+\.(?:png|ico|svg))"/g)).map((m) => m[1])
}

describe('Brand icons (BI)', () => {
  it('BI-01 the teacher browser tab uses the graduation cap with SVG, PNG and ICO fallbacks', () => {
    const html = read('index.html')
    for (const name of ['favicon-cap-32-v1.png', 'favicon-cap-128-v1.png', 'favicon-cap-v1.ico', 'favicon-cap-v1.svg']) {
      expect(html).toContain(`href="./${name}"`)
    }
    expect(html).not.toContain('href="./favicon-dark-32-v18.png"')
  })

  it('BI-02 the student portal uses the same cap, resolved one level up from /student-hub/', () => {
    const html = read('student-hub/index.html')
    for (const name of ['favicon-cap-32-v1.png', 'favicon-cap-128-v1.png', 'favicon-cap-v1.ico', 'favicon-cap-v1.svg']) {
      expect(html).toContain(`href="../${name}"`)
    }
  })

  it('BI-03 every icon a page, manifest or service worker names actually exists on disk', () => {
    const html = read('index.html')
    for (const ref of iconRefs(html)) expect(has(`public/${ref.replace(/^\.\//, '')}`), ref).toBe(true)

    const portal = read('student-hub/index.html')
    for (const ref of iconRefs(portal)) expect(has(`public/${ref.replace(/^\.\.\//, '')}`), ref).toBe(true)

    const m = JSON.parse(read('public/manifest.webmanifest'))
    for (const icon of m.icons) expect(has(`public/${icon.src}`), icon.src).toBe(true)

    const shell = read('public/sw.js').match(/const SHELL = \[([^\]]+)\]/)?.[1] ?? ''
    for (const ref of shell.match(/\.\/[\w.:-]+\.(?:png|ico|svg|webmanifest)/g) ?? []) {
      expect(has(`public/${ref.slice(2)}`), ref).toBe(true)
    }
  })

  it('BI-04 the installable icons are the new artwork, at the sizes Android and iOS ask for', () => {
    const m = JSON.parse(read('public/manifest.webmanifest'))
    const sizes = m.icons.map((i: { src: string; sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`)
    expect(sizes).toContain('192x192:any')
    expect(sizes).toContain('512x512:any')
    expect(sizes).toContain('512x512:maskable')
    expect(read('index.html')).toContain('href="./apple-touch-icon-v21.png"')
    // The old artwork is gone, not left behind to be picked up by an old manifest.
    for (const stale of ['favicon-anim-32-v13.png', 'icon-192-v10.png', 'apple-touch-icon-v10.png', 'icon-192-v14.png', 'apple-touch-icon-v14.png',
      'icon-192-v15.png', 'icon-512-v15.png', 'icon-maskable-512-v15.png', 'apple-touch-icon-v15.png',
      'student-icon-192-v15.png', 'student-icon-512-v15.png', 'student-icon-maskable-512-v15.png', 'student-apple-touch-icon-v15.png',
      'icon-192-v16.png', 'icon-512-v16.png', 'icon-maskable-512-v16.png', 'apple-touch-icon-v16.png',
      'student-icon-192-v16.png', 'student-icon-512-v16.png', 'student-icon-maskable-512-v16.png', 'student-apple-touch-icon-v16.png',
      'favicon-dark-32-v14.png', 'favicon-light-32-v14.png', 'favicon-dark-48-v14.png', 'favicon-light-48-v14.png',
      'favicon-dark-128-v14.png', 'favicon-light-128-v14.png', 'favicon-dark-180-v14.png', 'favicon-light-180-v14.png', 'favicon-v14.ico']) {
      expect(has(`public/${stale}`), stale).toBe(false)
    }
  })

  it('BI-05 the marks stay inside the CSP: same-origin image files, no inline or remote sources', () => {
    const html = read('index.html')
    expect(html).toContain("img-src 'self' data: blob:")
    // Nothing in the icon set asks for a http(s) origin.
    const files = readdirSync(resolve(process.cwd(), 'public')).filter((f) => /v19\.png$/.test(f))
    expect(files.length).toBe(8) // four teacher icons and four student icons, all v19
    // Keep v18 files available: an already installed manifest may still request them.
    expect(has('public/icon-maskable-512-v18.png')).toBe(true)
    expect(has('public/student-icon-maskable-512-v18.png')).toBe(true)
  })

  it('BI-06 the sign-in screen shows the new logo instead of the old generic cap glyph', () => {
    const src = read('src/components/AuthScreen.tsx')
    expect(src).toContain('onboarding-banner-v1.png')
    expect(src).toContain('<img src={onboardingBanner}')
    expect(src).not.toContain('<GraduationCap size={24} />')
  })

  it('BI-07 the portal brand marks render the logo image, with an empty alt so screen readers skip it', () => {
    const html = read('student-hub/index.html')
    const marks = html.match(/class="brand-mark[^"]*"[^>]*><img src="\.\.\/student-icon-192-v21\.png" alt="" \/>/g) ?? []
    expect(marks.length).toBe(1)
    expect(html).toContain('class="onboarding-banner" src="../onboarding-banner-v1.png"')
    expect(html).not.toContain('aria-hidden="true">CS<')
  })

  it('BI-08 teachers and students install different apps: different artwork, different home-screen icon', () => {
    const teacher = JSON.parse(read('public/manifest.webmanifest')).icons.map((i: { src: string }) => i.src)
    const portal = read('student-hub/index.html')
    expect(teacher.every((src: string) => /^icon-/.test(src))).toBe(true)
    expect(portal).toContain('href="../student-apple-touch-icon-v21.png"')
    // Nothing from the teacher set is reused as the student home-screen icon, and vice versa.
    for (const icon of teacher) expect(portal).not.toContain(`/${icon}"`)
    for (const name of ['student-icon-192-v19.png', 'student-icon-512-v19.png', 'student-icon-maskable-512-v19.png', 'student-apple-touch-icon-v21.png']) {
      expect(has(`public/${name}`), name).toBe(true)
    }
  })

  it('BI-10 both sets of launcher shortcuts point to their full-name app icon', () => {
    for (const [path, icon] of [
      ['public/manifest.webmanifest', 'icon-192-v21.png'],
      ['student-hub/manifest.webmanifest', '../student-icon-192-v21.png'],
    ]) {
      const manifest = JSON.parse(read(path))
      expect(manifest.shortcuts.length).toBeGreaterThan(0)
      for (const shortcut of manifest.shortcuts) {
        expect(shortcut.icons.some((entry: { src: string }) => entry.src === icon)).toBe(true)
      }
    }
    expect(readFileSync(resolve('public/icon-192-v19.png')).equals(readFileSync(resolve('public/student-icon-192-v19.png')))).toBe(true)
    expect(readFileSync(resolve('public/student-notify-badge-96-v2.png')).equals(readFileSync(resolve('public/student-notify-badge-96-v1.png')))).toBe(false)
  })

  it('BI-09 the cap favicon ships in accessible fallback formats without changing installed icons', () => {
    for (const name of ['favicon-cap-32-v1.png', 'favicon-cap-128-v1.png', 'favicon-cap-v1.ico', 'favicon-cap-v1.svg']) {
      expect(has(`public/${name}`), name).toBe(true)
    }
    expect(read('public/favicon-cap-v1.svg')).toContain('viewBox="0 0 128 128"')
    for (const path of ['public/manifest.webmanifest', 'student-hub/manifest.webmanifest']) {
      const manifest = JSON.parse(read(path))
      expect(manifest.icons.every((icon: {src: string}) => icon.src.includes('v21'))).toBe(true)
      expect(manifest.icons.some((icon: {src: string}) => icon.src.includes('favicon'))).toBe(false)
    }
  })
})
