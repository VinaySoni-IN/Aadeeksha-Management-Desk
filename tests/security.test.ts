import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const json = (path: string) => JSON.parse(read(path)) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
  rewrites?: { source: string; destination: string }[]
}

/** Header lookup for a given Vercel source pattern. */
function headerValue(source: string, key: string): string {
  const entry = json('vercel.json').headers.find((item) => item.source === source)
  return entry?.headers.find((header) => header.key.toLowerCase() === key.toLowerCase())?.value ?? ''
}

describe('Security checklist that the code can enforce (SEC)', () => {
  it('SEC-01 no environment file is tracked, and .gitignore keeps it that way', () => {
    const ignore = read('.gitignore')
    expect(ignore).toMatch(/^\.env$/m)
    expect(ignore).toMatch(/^\.env\.\*$/m)
    expect(ignore).toMatch(/^!\.env\.example$/m)
    // The example file may stay; a real one never.
    expect(() => read('.env')).toThrow()
  })

  it('SEC-02 no server secret reaches the browser bundle', () => {
    const client = readdirSync(resolve(process.cwd(), 'src/lib')) as string[]
    const files = [
      'src/lib/cloud.ts', 'src/lib/studentHub.ts', 'student-hub/portal.js',
      'student-hub/config.json', ...client.filter((file) => file.endsWith('.ts')).map((file) => `src/lib/${file}`),
    ]
    const source = files.map((file) => read(file)).join('\n')
    expect(source).not.toMatch(/service_role/)
    expect(source).not.toMatch(/sk_live_|sk_test_|AKIA[0-9A-Z]{16}/)
    expect(source).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY/)
    // The publishable key is the only credential in the browser, and it is an anon JWT.
    const config = JSON.parse(read('student-hub/config.json')) as { supabaseAnonKey: string }
    const payload = JSON.parse(Buffer.from(config.supabaseAnonKey.split('.')[1], 'base64').toString()) as { role: string }
    expect(payload.role).toBe('anon')
  })

  it('SEC-03 the app ships no source maps', () => {
    const vite = read('vite.config.ts')
    expect(vite).not.toMatch(/sourcemap:\s*true/)
    expect(vite).not.toMatch(/sourcemap:\s*['"]inline['"]/)
  })

  it('SEC-04 both pages carry a strict CSP and cannot be framed', () => {
    const app = read('index.html')
    const portal = read('student-hub/index.html')
    for (const html of [app, portal]) {
      expect(html).toMatch(/Content-Security-Policy/)
      const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? ''
      expect(policy).toContain("default-src 'self'")
      const scriptSrc = policy.match(/script-src ([^;]+)/)?.[1] ?? ''
      expect(scriptSrc).not.toContain("'unsafe-inline'")
      expect(scriptSrc).not.toContain("'unsafe-eval'")
      expect(scriptSrc).not.toContain('*')
      expect(policy).toContain("object-src 'none'")
      expect(policy).toContain("base-uri 'self'")
      expect(policy).toContain("form-action 'self'")
    }
    // A meta CSP cannot express frame-ancestors, so the header has to exist as well.
    expect(headerValue('/((?!student-hub/|students-hub/).*)', 'Content-Security-Policy')).toContain("frame-ancestors 'none'")
    expect(headerValue('/student-hub/(.*)', 'Content-Security-Policy')).toContain("frame-ancestors 'none'")
    expect(headerValue('/((?!student-hub/|students-hub/).*)', 'X-Frame-Options')).toBe('DENY')
  })

  it('SEC-05 transport and sniffing headers are set for every response', () => {
    expect(headerValue('/((?!student-hub/|students-hub/).*)', 'Strict-Transport-Security')).toMatch(/max-age=31536000|max-age=63072000/)
    expect(headerValue('/((?!student-hub/|students-hub/).*)', 'Strict-Transport-Security')).toContain('includeSubDomains')
    expect(headerValue('/((?!student-hub/|students-hub/).*)', 'X-Content-Type-Options')).toBe('nosniff')
    expect(headerValue('/((?!student-hub/|students-hub/).*)', 'Referrer-Policy')).toBe('no-referrer')
    expect(headerValue('/((?!student-hub/|students-hub/).*)', 'Cross-Origin-Opener-Policy')).toBe('same-origin')
    expect(headerValue('/student-hub/(.*)', 'X-Content-Type-Options')).toBe('nosniff')
  })

  it('SEC-06 nothing opens CORS up, and the static host has no API routes to protect', () => {
    const vercel = read('vercel.json')
    expect(vercel).not.toMatch(/Access-Control-Allow-Origin/i)
    // No server code at all: the app talks to Supabase directly with the caller's own JWT.
    expect(json('vercel.json').rewrites?.every((rule) => rule.destination.endsWith('index.html'))).toBe(true)
  })

  it('SEC-07 storage reads are keyed on the device token, never on a caller-supplied batch', () => {
    const portal = read('student-hub/portal.js')
    expect(portal).toContain("'X-Student-Hub-Device'")
    expect(portal).not.toContain("'X-Student-Hub-Batch'")
    expect(portal).not.toContain("'X-Student-Hub-Teacher-Id'")

    const sql = read('supabase/migrations/20261126090000_security_hardening.sql')
    expect(sql).toContain('create or replace function public.student_hub_file_allowed(p_path text)')
    expect(sql).toContain('security definer')
    expect(sql).toMatch(/s\.device_token = coalesce\(\(current_setting\('request\.headers', true\)\)::json ->> 'x-student-hub-device', ''\)/)
    expect(sql).toContain("coalesce(s.access_status, 'active') in ('active', 'paid')")
    expect(sql).toContain('create policy student_notes_objects_scoped_read on storage.objects')
  })

  it('SEC-08 uploads cannot store something a browser would run', () => {
    const lib = read('src/lib/studentHub.ts')
    expect(lib).toContain('export function isAllowedNoteMime')
    expect(lib).toContain("'text/html'")
    expect(lib).toContain("'image/svg+xml'")
    expect(lib).toContain('if (!isAllowedNoteMime(file.type))')
    const portal = read('student-hub/portal.js')
    // Opening a downloaded blob must not run a page on this origin.
    expect(portal).toContain('RENDERABLE_TYPES')
    expect(portal).toContain('const asDownload = download || RENDERABLE_TYPES.includes(blobMime(blob))')
    const sql = read('supabase/migrations/20261126090000_security_hardening.sql')
    expect(sql).toContain('allowed_mime_types')
    expect(sql).toContain("'application/pdf'")
  })

  it('SEC-09 anonymous callers get the portal RPCs and nothing else', () => {
    const sql = read('supabase/migrations/20261126090000_security_hardening.sql')
    expect(sql).toContain('revoke all on function public.handle_new_user() from public, anon, authenticated')
    expect(sql).toContain('revoke all on function public.log_state() from public, anon, authenticated')
    expect(sql).toContain('revoke execute on function public.student_hub_meeting_sync() from public, anon')
    // The portal needs exactly these, and the file check that replaced the header policy. The three
    // push RPCs are added by the alerts migration and still keyed on the device token.
    const portal = read('student-hub/portal.js')
    const calls = [...portal.matchAll(/client\.rpc\('([a-z_]+)'/g)].map((match) => match[1])
    expect(new Set(calls)).toEqual(new Set([
      'redeem_magic_link', 'verify_student_session', 'log_student_activity',
      'get_student_batch_data', 'get_single_student_note',
      'save_push_subscription', 'delete_push_subscription', 'my_push_state',
    ]))
    // The lookup those RPCs share stays internal: anon can never ask who owns a device token.
    const push = read('supabase/migrations/20261127090000_student_hub_push_alerts.sql')
    expect(push).toContain('revoke all on function public.push_student_for_device(text) from public, anon, authenticated')
    // And the subscription table itself is never handed to anon.
    expect(push).toContain('revoke all on public.student_push_subs from public, anon, authenticated')
  })

  it('SEC-10 backend wording never reaches a teacher', () => {
    const cloud = read('src/lib/cloud.ts')
    expect(cloud).toContain('relation "|column "|constraint "|function public\\.')
    const portal = read('student-hub/portal.js')
    expect(portal).toContain("return 'Could not load Students-Hub right now. Please try again.'")
  })

  it('SEC-11 dependencies are pinned to real, published ranges', () => {
    const pkg = JSON.parse(read('package.json')) as {
      dependencies: Record<string, string>
      devDependencies: Record<string, string>
    }
    for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      expect(name).toMatch(/^(@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*$/)
      expect(range).toMatch(/^[~^]\d+\.\d+\.\d+/)
      expect(range).not.toContain('latest')
      expect(range).not.toContain('github:')
    }
    // The lockfile is committed, so a clean install is the lockfile and not a re-resolution.
    expect(read('package-lock.json').length).toBeGreaterThan(1000)
  })

  it('SEC-12 no working login is published in the docs', () => {
    // A README is a public page. A demo account there is a live door into the product, whatever its
    // row count, so credentials must never come back: not as a table, not as a "user / pass" line.
    // Any markdown a visitor can read on GitHub counts, not just README and docs/: the licence, the
    // security policy and the release notes are public pages too. (The product is proprietary, so the
    // former contribution guide, conduct policy and issue/PR templates no longer exist.)
    const docs = [
      'README.md',
      'SECURITY.md',
      'LICENSE',
      'android/release-notes.md',
      ...readdirSync('docs')
        .filter((name) => name.endsWith('.md'))
        .map((name) => `docs/${name}`),
    ]
    const credentialRow = /`[^`]*@[^`]*`\s*\|\s*`[^`]{6,}`/
    const passwordish = /password\s*[:=]\s*`?[^`\s]{6,}/i

    for (const file of docs) {
      const text = read(file)
      expect(text, file).not.toMatch(credentialRow)
      expect(text, file).not.toMatch(passwordish)
      // The deleted demo account must stay deleted, by name.
      expect(text.toLowerCase(), file).not.toContain('coachingsathi.app')
    }
  })

  const HARDENING = 'supabase/migrations/20261223080000_security_hardening_2.sql'

  it('SEC-13 a push endpoint must be a browser push service, in the database and in the function', () => {
    const sql = read(HARDENING)
    expect(sql).toContain('if not public.push_endpoint_allowed(p_endpoint) then')
    const fn = read('supabase/functions/notify-students/index.ts')
    for (const host of ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']) {
      expect(sql).toContain(host.replace(/\./g, '\\.'))
      expect(fn).toContain(`'${host}'`)
    }
    expect(fn).toContain("redirect: 'manual'")
    expect(fn).toContain('AbortSignal.timeout(PUSH_TIMEOUT_MS)')
    // Knowing an endpoint is not enough to take it over: the browser's own keys have to match.
    expect(sql).toMatch(/where t\.student_id = excluded\.student_id\s+or \(t\.p256dh = excluded\.p256dh and t\.auth = excluded\.auth\)/)
  })

  it('SEC-14 deleting an account never touches storage tables or a dropped table, which would abort it', () => {
    const sql = read(HARDENING)
    const body = sql.slice(sql.indexOf('function public.delete_me()'), sql.indexOf('revoke all on function public.delete_me()'))
    expect(body).not.toContain('storage.objects')
    expect(body).not.toContain('student_hub_students')
    for (const table of ['students', 'student_notes', 'live_meetings', 'folders', 'emergency_snapshots', 'cloud_backups', 'profiles']) {
      expect(body).toContain(`delete from public.${table} `)
    }
    expect(body).toContain('delete from auth.users where id = who')
    // A later migration must not bring the broken version back.
    const newest = readdirSync('supabase/migrations').sort()
      .filter((name) => read(`supabase/migrations/${name}`).includes('function public.delete_me()')).at(-1)!
    expect(read(`supabase/migrations/${newest}`)).not.toMatch(/delete from storage\.objects/)
  })

  it('SEC-15 magic links expire everywhere they are read', () => {
    const sql = read(HARDENING)
    expect(sql).toContain("set default now() + interval '7 days'")
    expect(sql).toContain('and not is_used and expires_at > now()')
    expect(sql.match(/not l\.is_used and l\.expires_at > now\(\)/g)).toHaveLength(2)
  })

  it('SEC-16 the server, not the caller, names activity entries and owns the profile email', () => {
    const sql = read(HARDENING)
    const log = sql.slice(sql.indexOf('function public.log_student_activity('), sql.indexOf('revoke all on function public.log_student_activity'))
    expect(log.slice(log.indexOf('begin'))).not.toContain('p_ref_title')
    expect(sql).toContain('before insert or update on public.profiles')
    expect(read('src/lib/auth.ts')).not.toContain('email_canonical')
  })

  it('SEC-17 tables start closed, and client roles never hold TRUNCATE', () => {
    const sql = read(HARDENING)
    expect(sql).toContain('alter default privileges in schema public revoke all on tables from anon, authenticated')
    expect(sql).toContain('revoke all on public.profiles from public, anon, authenticated')
    expect(sql).toContain('revoke all on public.sync_log from public, anon, authenticated')
    expect(sql).toContain('revoke all on public.push_announcements from public, anon, authenticated')
  })

  it('SEC-18 every function this migration adds takes back the default PUBLIC execute', () => {
    const sql = read(HARDENING)
    const names = [...sql.matchAll(/create or replace function public\.([a-z_]+)\(/g)].map((match) => match[1])
    expect(names.length).toBeGreaterThan(8)
    for (const name of names) {
      expect(sql, name).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated`))
    }
  })

  it('SEC-19 only the publish job may write to the repository, and it runs no dependency code', () => {
    const workflow = read('.github/workflows/android.yml')
    expect(workflow).toMatch(/^permissions:\n {2}contents: read$/m)
    const publish = workflow.slice(workflow.indexOf('\n  publish:'))
    expect(publish).toContain('contents: write')
    expect(publish).not.toMatch(/npm |gradlew/)
  })
})
