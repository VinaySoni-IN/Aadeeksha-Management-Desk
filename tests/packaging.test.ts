import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import zlib from 'node:zlib'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const has = (path: string) => existsSync(resolve(process.cwd(), path))

/** Colour type from a PNG IHDR chunk; 6 = RGBA, 4 = grey+alpha, anything else is opaque or palette. */
function pngColourType(path: string) {
  const buf = readFileSync(resolve(process.cwd(), path))
  expect(buf.readUInt32BE(0), `${path} is a PNG`).toBe(0x89504e47)
  expect(buf.toString('ascii', 12, 16), `${path} has an IHDR`).toBe('IHDR')
  return { colourType: buf[25], width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

const ICONS = [
  'public/icon-192-v21.png',
  'public/icon-512-v21.png',
  'public/icon-maskable-512-v21.png',
  'public/apple-touch-icon-v21.png',
  'public/student-icon-192-v21.png',
  'public/student-icon-512-v21.png',
  'public/student-icon-maskable-512-v21.png',
  'public/student-apple-touch-icon-v21.png',
]

describe('Product packaging (PP)', () => {
  const APP = 'https://aadeeksha-management-desk-code-with-vinay1.vercel.app/'

  it('PP-01 the licence is proprietary, and the README advertises exactly that', () => {
    const licence = read('LICENSE')
    expect(licence).toMatch(/Proprietary Software Notice/)
    expect(licence).toContain('All rights reserved')
    expect(licence).toContain('Aadeeksha Coaching Classes')
    expect(licence).not.toMatch(/^MIT License/m)
    expect(licence).not.toContain('Permission is hereby granted, free of charge')
    const readme = read('README.md')
    expect(readme).toContain('## License')
    expect(readme).toContain('[LICENSE](LICENSE)')
    expect(readme).not.toContain('[MIT](LICENSE)')
    expect(readme).not.toContain('license-MIT')
    expect(readme).not.toMatch(/use it, fork it/i)
  })

  it('PP-02 no open-source community scaffolding is left behind', () => {
    for (const gone of ['CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', '.github/ISSUE_TEMPLATE', '.github/PULL_REQUEST_TEMPLATE.md', '.github/workflows/pages.yml']) {
      expect(has(gone), `${gone} has been removed`).toBe(false)
    }
    expect(read('README.md')).not.toMatch(/\n## Contributing/)
    // Maintenance automation is not community scaffolding: Dependabot and CI stay.
    expect(has('.github/dependabot.yml')).toBe(true)
    expect(has('.github/workflows/ci.yml')).toBe(true)
    expect(has('.github/workflows/android.yml')).toBe(true)
  })

  it('PP-03 the security policy routes reports to the owner privately, never to a public issue', () => {
    const policy = read('SECURITY.md')
    expect(policy).toContain('vinay.sanjaysoni@gmail.com')
    expect(policy).toMatch(/not\*{0,2} open a public issue/i)
    expect(policy).toContain('docs/SECURITY_AUDIT.md')
    // It may name the public anon key, but no password, token or working login.
    expect(policy).not.toMatch(/password\s*[:=]\s*\S+/i)
    expect(policy).not.toMatch(/eyJhbGciOi[\w-]{10,}/)
  })

  it('PP-04 the docs speak only of this product: no former name, no public demo, no upstream project', () => {
    const markdown = ['README.md', 'SECURITY.md', 'docs/apps.md', 'docs/pwa.md', 'docs/android.md', 'docs/SECURITY_AUDIT.md',
      'docs/STUDENT_HUB_BATCH_UPDATE.md', 'docs/whatsapp-blurb.md', 'android/release-notes.md']
    for (const file of markdown) {
      const text = read(file)
      expect(text, `${file} carries no former name`).not.toMatch(/coaching[- ]sathi/i)
      expect(text, `${file} links no public demo`).not.toContain('github.io')
      expect(text, `${file} names no upstream`).not.toMatch(/upstream/i)
    }
    for (const file of readdirSync('docs/apps')) {
      if (!file.endsWith('.png')) continue
      const allowed = ['banner.png', 'teacher-app-icon.png', 'student-hub-icon.png', 'open-app.png']
      expect(allowed, `docs/apps/${file} is one of this product's own assets`).toContain(file)
    }
  })

  it('PP-05 the README reads as the product page: badge row, one gold call to action, then the two apps', () => {
    const readme = read('README.md')
    expect(readme).toMatch(/^# Aadeeksha Coaching Classes — Institution Management Desk/m)
    expect(readme).toContain('Proprietary')
    expect(readme).toContain('emergency snapshots and manual cloud backup.')
    // One call to action, between the badges and the first section, pointing at the production app.
    expect(readme, 'an "Open Aadeeksha" button').toMatch(
      new RegExp(`<a href="${APP.replace(/[./]/g, '\\$&')}"><img src="docs/apps/open-app\\.png" alt="Open Aadeeksha" height="\\d+"></a>`),
    )
    const cta = readme.indexOf('docs/apps/open-app.png')
    expect(cta, 'the call to action comes after the intro').toBeGreaterThan(readme.indexOf('emergency snapshots and manual cloud backup.'))
    expect(cta, 'just below the last badge').toBeGreaterThan(readme.indexOf('[![Licence: proprietary]'))
    expect(cta, 'and above the first section').toBeLessThan(readme.indexOf('## Two apps, one class'))

    // Read order: the two apps come first, the repo map second, then deployment, screenshots, features, install.
    const order = ['## Two apps, one class', '## Project layout', '## Deployment', '## Screenshots', '## Features', '## Install as an app', '## Privacy and security', '## License']
    const positions = order.map((heading) => readme.indexOf(heading))
    expect(positions.every((at) => at >= 0), 'every top-level section is present').toBe(true)
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i - 1], `${order[i - 1]} comes before ${order[i]}`).toBeLessThan(positions[i])
    }
    // Nothing but the title and the intro sits above the two apps.
    expect(readme.slice(0, positions[0])).not.toMatch(/\n## /)

    // The diagram is a real mermaid block about the two apps this product ships.
    const block = readme.match(/```mermaid\n([\s\S]*?)```/)
    expect(block, 'README has a mermaid flowchart').toBeTruthy()
    const diagram = (block as RegExpMatchArray)[1]
    expect(diagram).toContain('flowchart LR')
    expect(diagram).toContain('Aadeeksha')
    expect(diagram).toContain('Students-Hub')
    expect(diagram).toContain('magic link')
  })

  it('PP-06 the README and docs/apps.md describe the two apps with their real icons and the real banner', () => {
    const readme = read('README.md')
    expect(readme).toContain('## Two apps, one class')
    expect(readme).toContain('docs/apps/banner.png')
    expect(readme).toContain('docs/apps/teacher-app-icon.png')
    expect(readme).toContain('docs/apps/student-hub-icon.png')
    expect(readme).toContain('(docs/apps.md)')
    const doc = read('docs/apps.md')
    expect(doc).toContain('```mermaid')
    expect(doc).toContain('flowchart LR')
    for (const link of Array.from(doc.matchAll(/\]\((?!https?:|#)([^)]+)\)/g)).map((m) => m[1])) {
      expect(has(resolve(process.cwd(), 'docs', link)) || has(link), `docs/apps.md links ${link}`).toBe(true)
    }

    // Both Home Screen icons are the files the two apps install with, copied unchanged.
    const icons: [string, string][] = [
      ['docs/apps/teacher-app-icon.png', 'public/icon-192-v21.png'],
      ['docs/apps/student-hub-icon.png', 'public/student-icon-192-v21.png'],
    ]
    for (const [shown, shipped] of icons) {
      expect(has(shipped), shown).toBe(true)
      expect(pngColourType(shown).colourType, `${shown} keeps its transparent corners`).toBe(6)
      expect(readFileSync(shown).equals(readFileSync(shipped)), `${shown} is ${shipped}`).toBe(true)
      expect(doc, `${shown} is shown in the page`).toContain(`src="apps/${shown.split('/').pop()}"`)
    }

    // The banner is the product's artwork: wide, and light enough to open a README on 3G.
    const banner = 'docs/apps/banner.png'
    expect(has(banner), banner).toBe(true)
    const size = pngColourType(banner)
    expect(`${size.width}x${size.height}`, 'a wide banner, not a square').toBe('1600x640')
    const bytes = readFileSync(resolve(process.cwd(), banner)).length
    expect(bytes, `${banner} is ${Math.round(bytes / 1024)} KB`).toBeLessThan(400 * 1024)
    expect(doc).toContain('src="apps/banner.png"')
    expect(doc).toContain('## Artwork in `docs/apps/`')

    const button = 'docs/apps/open-app.png'
    expect(pngColourType(button).colourType, `${button} is a transparent PNG`).toBe(6)
  })

  it('PP-07 the README shows a 3 x 3 screenshot grid — nine real shots, three per row', () => {
    const readme = read('README.md')
    const grid = readme.slice(readme.indexOf('|  |  |  |'), readme.indexOf('### About the sample data'))
    expect(grid.length).toBeGreaterThan(500)
    const rows = grid.split('\n').filter((line) => line.trim().startsWith('|'))
    expect(rows.length).toBe(8)
    const imageRows = rows.filter((line) => line.includes('<img'))
    expect(imageRows.length).toBe(3)
    for (const row of imageRows) {
      expect(row.match(/<img/g)?.length, `three shots per row: ${row.slice(0, 40)}`).toBe(3)
    }
    const refs = Array.from(grid.matchAll(/src="(docs\/screenshots\/[\w.-]+\.png)"/g)).map((m) => m[1])
    expect(refs.length).toBe(9)
    expect(new Set(refs).size, 'no screenshot is used twice').toBe(9)
    for (const ref of refs) {
      expect(has(ref), ref).toBe(true)
      const { width, height } = pngColourType(ref)
      expect(`${width}x${height}`, ref).toBe('780x1688')
    }
  })
})

describe('Installable PWA (PWA)', () => {
  it('PWA-01 every app icon is RGBA, so it sits on a launcher without a square plate behind it', () => {
    for (const icon of ICONS) {
      const { colourType } = pngColourType(icon)
      expect(colourType, `${icon} has an alpha channel`).toBe(6)
    }
  })

  it('PWA-02 the icons are transparent at the corner and opaque in the middle', () => {
    // Decoding a 512px PNG in a unit test is not worth it: assert the alpha byte of the corner
    // and centre pixels through the same IDAT the browser reads. See tests/helpers below.
    const { alphaAt } = decodePng('public/icon-192-v21.png')
    const { width, height } = pngColourType('public/icon-192-v21.png')
    expect(alphaAt(0, 0)).toBe(0)
    expect(alphaAt(width - 1, 0)).toBe(0)
    expect(alphaAt(0, height - 1)).toBe(0)
    expect(alphaAt(width - 1, height - 1)).toBe(0)
    expect(alphaAt(Math.floor(width / 2), Math.floor(height / 2))).toBe(255)
  })

  it('PWA-02b icons have smooth rounded-square corners and no added outline', () => {
    for (const path of ICONS) {
      const { width, height } = pngColourType(path)
      expect(width, path).toBe(height)
    }
    const icon = decodePng('public/icon-512-v21.png')
    // Rounded corners, opaque sides and middle: a squircle, not a circle.
    expect(icon.alphaAt(0, 0)).toBe(0)
    expect(icon.alphaAt(256, 0)).toBe(255)
    expect(icon.alphaAt(0, 256)).toBe(255)
    expect(icon.alphaAt(50, 50)).toBe(255)
    // The high-resolution corner is antialiased, not a jagged cutout.
    expect(icon.alphaAt(37, 37)).toBeGreaterThan(0)
    expect(icon.alphaAt(37, 37)).toBeLessThan(255)
    // iOS receives a full-bleed tile and applies its own native rounded mask.
    expect(decodePng('public/apple-touch-icon-v21.png').alphaAt(0, 0)).toBe(255)
    // Sample the former frame/ring locations in all variants: navy, not gold.
    for (const [path, x, y] of [
      ['public/icon-512-v21.png', 256, 7],
      ['public/icon-maskable-512-v21.png', 256, 54],
      ['android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png', 216, 86],
    ] as const) {
      const [r, g, b] = decodePng(path).rgbAt(x, y)
      expect(b, path).toBeGreaterThan(r)
      expect(b, path).toBeGreaterThan(g)
    }
  })

  it('PWA-02a the full-bleed artwork fits inside the maskable and adaptive safe circles', () => {
    for (const [path, radius] of [
      ['public/icon-maskable-512-v21.png', 0.4],
      ['android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png', 33 / 108],
    ] as const) {
      const img = decodePng(path)
      expect(img.alphaAt(0, 0), `${path} is full bleed`).toBe(255)
      const xs: number[] = []
      const ys: number[] = []
      let maxRadius = 0
      for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
        const [r, g, b] = img.rgbAt(x, y)
        if ((r > 165 && g > 125 && b < 105) || (r > 185 && g > 185 && b > 185)) {
          const distance = Math.hypot(x + .5 - img.width / 2, y + .5 - img.height / 2) / img.width
          xs.push(x); ys.push(y)
          maxRadius = Math.max(maxRadius, distance)
        }
      }
      expect(xs.length, `${path} contains the logo and lettering`).toBeGreaterThan(100)
      expect(maxRadius, `${path} fits the safe circle`).toBeLessThanOrEqual(radius + .002)
      if (path.startsWith('public/')) {
        expect((Math.max(...xs) - Math.min(...xs)) / img.width, 'lettering fills the icon').toBeGreaterThan(.59)
        expect((Math.max(...ys) - Math.min(...ys)) / img.height, 'logo fills the icon vertically').toBeGreaterThan(.65)
      }
    }
  })

  it('PWA-03 the manifest declares the install metadata Chrome and Android read', () => {
    const m = JSON.parse(read('public/manifest.webmanifest'))
    expect(m.lang).toBe('en-IN')
    expect(m.dir).toBe('ltr')
    expect(m.prefer_related_applications).toBe(false)
    expect(m.display).toBe('standalone')
    expect(m.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true)
    expect(m.icons.filter((i: { purpose: string }) => i.purpose === 'any').length).toBeGreaterThanOrEqual(2)

    // Install screenshots drive the richer Android install sheet; both files must ship in public/.
    expect(Array.isArray(m.screenshots)).toBe(true)
    expect(m.screenshots.length).toBeGreaterThanOrEqual(4)
    for (const shot of m.screenshots as { src: string; sizes: string; form_factor: string }[]) {
      expect(has(`public/${shot.src}`), shot.src).toBe(true)
      expect(shot.form_factor).toBe('narrow')
      expect(shot.sizes).toBe('780x1688')
    }
  })

  it('PWA-04 the Student Portal manifest carries the same install metadata', () => {
    const m = JSON.parse(read('student-hub/manifest.webmanifest'))
    expect(m.lang).toBe('en-IN')
    expect(m.dir).toBe('ltr')
    expect(m.prefer_related_applications).toBe(false)
    expect(m.start_url).toBe('./')
    for (const icon of m.icons as { src: string }[]) {
      expect(has(`public/${icon.src.replace(/^\.\.\//, '')}`), icon.src).toBe(true)
    }
  })

  it('PWA-05 both pages bust the manifest cache when the manifest changes', () => {
    expect(read('index.html')).toContain('manifest.webmanifest?v=24')
    expect(read('student-hub/index.html')).toContain('manifest.webmanifest?v=9')
  })
})

/** Minimal PNG reader: enough to read one alpha byte out of an RGBA image. */
function decodePng(path: string) {
  const buf = readFileSync(resolve(process.cwd(), path))
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const depth = buf[24]
  const colour = buf[25]
  if (depth !== 8 || (colour !== 6 && colour !== 2)) throw new Error(`unsupported png: depth ${depth} colour ${colour}`)
  const idat: Buffer[] = []
  let pos = 8
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    if (type === 'IDAT') idat.push(buf.subarray(pos + 8, pos + 8 + len))
    if (type === 'IEND') break
    pos += 12 + len
  }
  const ch = colour === 6 ? 4 : 3
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = width * ch
  const out = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    const cur = out.subarray(y * stride, (y + 1) * stride)
    const prev = y ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride)
    for (let i = 0; i < stride; i += 1) {
      const a = i >= ch ? cur[i - ch] : 0
      const b = prev[i]
      const c = i >= ch ? prev[i - ch] : 0
      let v = line[i]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      cur[i] = v & 0xff
    }
  }
  return {
    width, height,
    alphaAt: (x: number, y: number) => (ch === 4 ? out[(y * width + x) * 4 + 3] : 255),
    rgbAt: (x: number, y: number) => {
      const offset = (y * width + x) * ch
      return [out[offset], out[offset + 1], out[offset + 2]]
    },
  }
}
