import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { get } from 'node:http'
import { createServer } from 'vite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { magicLinkUrl, noteShareUrl, studentHubUrl } from '../src/lib/studentHub'

const read = (file: string) => readFileSync(file, 'utf8')
afterEach(() => vi.unstubAllGlobals())

describe('Students-Hub URL compatibility', () => {
  it('generates canonical teacher links without losing an installation subpath or encoding', () => {
    vi.stubGlobal('location', new URL('https://example.test/coaching/'))
    expect(studentHubUrl()).toBe('https://example.test/coaching/students-hub/')
    expect(magicLinkUrl('abc+123')).toBe('https://example.test/coaching/students-hub/?token=abc%2B123')
    expect(noteShareUrl('note 1')).toBe('https://example.test/coaching/students-hub/?note=note%201')
  })

  it('never copies an address students cannot open: the Android app or a login-protected Vercel alias', () => {
    const hub = 'https://aadeeksha-management-desk.vercel.app/students-hub/'
    for (const page of ['https://localhost/', 'https://aadeeksha-management-desk-code-with-vinay1.vercel.app/?go=hub', 'https://aadeeksha-management-desk-git-main-code-with-vinay1.vercel.app/', 'https://aadeeksha-management-desk.vercel.app/']) {
      vi.stubGlobal('location', new URL(page))
      expect(studentHubUrl(), page).toBe(hub)
      expect(magicLinkUrl('abc'), page).toBe(`${hub}?token=abc`)
      expect(noteShareUrl('n1'), page).toBe(`${hub}?note=n1`)
    }
    vi.stubGlobal('location', new URL('http://localhost:5173/'))
    expect(studentHubUrl(), 'a dev server keeps its own links').toBe('http://localhost:5173/students-hub/')
  })

  it('shares canonical note links from both old and new portal pages', () => {
    const src = read('student-hub/portal.js')
    const snippet = src.slice(src.indexOf('function noteShareUrl(noteId)'), src.indexOf('function scrollToDeepLink()'))
    for (const path of ['student-hub/', 'students-hub/', 'student-hub/index.html', 'students-hub/index.html']) {
      const location = new URL(`https://example.test/coaching/${path}?token=private`)
      const share = runInNewContext(`${snippet}; noteShareUrl('note 1')`, { URL, location, cleanLine: (s: string) => s })
      expect(share).toBe('https://example.test/coaching/students-hub/?note=note%201')
      expect(share).not.toContain('token=')
    }
  })

  it('keeps legacy and new portal routes, equal security headers and separate PWA scopes', () => {
    const config = JSON.parse(read('vercel.json'))
    for (const path of ['/student-hub', '/students-hub']) {
      expect(config.redirects.some((r: {source: string; destination: string}) => r.source === path && r.destination === `${path}/`)).toBe(true)
    }
    const oldHeaders = config.headers.find((h: {source: string}) => h.source === '/student-hub/(.*)').headers
    const newHeaders = config.headers.find((h: {source: string}) => h.source === '/students-hub/(.*)').headers
    expect(newHeaders).toEqual(oldHeaders)
    expect(oldHeaders.find((h: {key: string}) => h.key === 'Content-Security-Policy').value).toContain("frame-ancestors 'none'")
    const manifest = JSON.parse(read('student-hub/manifest.webmanifest'))
    expect(manifest.id).toBe('./')
    expect(manifest.scope).toBe('./')
    expect(manifest.start_url).toBe('./')
    expect(read('student-hub/portal.js')).toContain("const SESSION_KEY = 'student_session'")
    expect(read('student-hub/portal.js')).toContain("'X-Student-Hub-Device'")
  })

  it('serves both routes and preserves query strings on slash normalization in the dev server', async () => {
    const server = await createServer({ logLevel: 'silent', server: { port: 0, host: '127.0.0.1' } })
    try {
      await server.listen()
      const address = server.httpServer?.address()
      if (!address || typeof address === 'string') throw new Error('Missing server address')
      const request = (path: string) => new Promise<{status: number; location?: string; body: string}>((resolve, reject) => {
        get({ hostname: '127.0.0.1', port: address.port, path }, (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk: string) => { body += chunk })
          res.on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, body }))
        }).on('error', reject)
      })
      for (const path of ['/student-hub', '/students-hub']) {
        const redirect = await request(`${path}?token=abc&note=n1`)
        expect(redirect.status).toBe(302)
        expect(redirect.location).toBe(`${path}/?token=abc&note=n1`)
        const page = await request(`${path}/?token=abc`)
        expect(page.status).toBe(200)
        expect(page.body).toContain('<title>Aadeeksha — Students-Hub</title>')
        expect((await request(`${path}/portal.js?v=17`)).body).toContain('redeem_magic_link')
        expect(JSON.parse((await request(`${path}/manifest.webmanifest`)).body).name).toContain('Students-Hub')
      }
    } finally {
      await server.close()
    }
  }, 15000)

  it('keeps both hub routes out of the teacher offline cache', () => {
    const handlers: Record<string, (event: unknown) => void> = {}
    const self = { location: { origin: 'https://example.test', href: 'https://example.test/sw.js' }, addEventListener: (name: string, fn: (event: unknown) => void) => { handlers[name] = fn } }
    runInNewContext(read('public/sw.js'), { self, URL })
    for (const path of ['/student-hub/', '/students-hub/', '/student-hub/portal.js', '/students-hub/portal.js']) {
      const respondWith = vi.fn()
      handlers.fetch({ request: { method: 'GET', url: `https://example.test${path}`, mode: 'navigate' }, respondWith })
      expect(respondWith, path).not.toHaveBeenCalled()
    }
  })

  it('opens legitimate alert deep links within either worker scope and blocks external targets', async () => {
    for (const scope of ['https://example.test/student-hub/', 'https://example.test/students-hub/']) {
      const handlers: Record<string, (event: unknown) => void> = {}
      const shown = vi.fn(async () => {})
      const self = {
        location: { href: `${scope}sw.js`, origin: 'https://example.test' },
        registration: { scope, showNotification: shown },
        addEventListener: (name: string, fn: (event: unknown) => void) => { handlers[name] = fn },
      }
      runInNewContext(read('student-hub/sw.js'), { self, URL })
      for (const [url, expected] of [['./?open=live', `${scope}?open=live`], ['./?open=notes', `${scope}?open=notes`], ['https://evil.test/', './'], ['/other/', './']]) {
        let pending: Promise<unknown> = Promise.resolve()
        handlers.push({ data: { json: () => ({ url }) }, waitUntil: (p: Promise<unknown>) => { pending = p } })
        await pending
        expect(shown.mock.lastCall?.[1].data.url).toBe(expected)
      }
    }
  })
})
