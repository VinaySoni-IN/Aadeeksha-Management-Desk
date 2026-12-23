import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { webcrypto } from 'node:crypto'
import ts from 'typescript'

// Run the actual edge handler with an in-memory Supabase and mocked push transport.
function fixture(options: { state?: string; teacher?: string; jobs?: object[]; expectedStart?: string; endpoint?: string; throttled?: boolean } = {}) {
  let handler!: (req: Request) => Promise<Response>
  const sent: { title: string; body: string; url: string; tag: string }[] = []
  const finish = vi.fn(async () => ({ error: null }))
  const meeting = { id: 'meeting-1', teacher_id: options.teacher ?? 'teacher-1', batch_name: 'Subhas batch', meeting_title: 'Physics', scheduled_start: '2030-06-01T10:45:00Z', expires_at: '2030-06-01T11:45:00Z', status: 'scheduled' }
  const subscription = { id: 'sub-1', student_id: 'student-1', device_token: 'linked', endpoint: options.endpoint ?? 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'key', auth: 'auth' }
  const student = { id: 'student-1', device_token: 'linked', batch_name: 'Subhas batch', is_activated: true, access_status: 'active' }
  const admin = {
    auth: { getUser: async () => ({ data: { user: { id: 'teacher-1' } }, error: null }) },
    rpc: async (name: string, args: unknown) => {
      if (name === 'student_hub_meeting_state') return { data: options.state ?? 'scheduled', error: null }
      if (name === 'validate_scheduled_alert_secret') return { data: (args as {p_secret: string}).p_secret === 'test-scheduler-secret-at-least-32-characters', error: null }
      if (name === 'claim_scheduled_class_alerts') return { data: options.jobs ?? [], error: null }
      if (name === 'finish_scheduled_class_alert') return finish(args)
      if (name === 'claim_push_announcement') return { data: !options.throttled, error: null }
      throw new Error(`unexpected ${name}`)
    },
    from: (table: string) => {
      const query = {
        select: () => query, eq: () => query, update: () => query, delete: () => query,
        maybeSingle: async () => ({ data: meeting, error: null }),
        in: async () => ({ data: [student], error: null }),
        then: (resolve: (data: unknown) => void) => resolve({ data: table === 'student_push_subs' ? [subscription] : [], error: null }),
      }
      return query
    },
  }
  const environment: Record<string, string> = { VAPID_PUBLIC_KEY: 'public', VAPID_PRIVATE_KEY: 'private', VAPID_SUBJECT: 'mailto:test@example.test', SUPABASE_URL: 'https://example.test', SUPABASE_SERVICE_ROLE_KEY: 'private', SCHEDULED_ALERTS_SECRET: 'test-scheduler-secret-at-least-32-characters' }
  const source = readFileSync('supabase/functions/notify-students/index.ts', 'utf8').replace(/^import .*\n/m, '')
  const js = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None })
  runInNewContext(`${js}\nvapidKey = async () => ({}); sendOne = async (_sub, body) => { capture.push(body); return new Response('', {status: 201}) }`, {
    Deno: { env: { get: (key: string) => environment[key] }, serve: (fn: typeof handler) => { handler = fn } },
    createClient: () => admin, Response, Request, TextEncoder, Uint8Array, DataView, URL, Date, Intl,
    crypto: webcrypto, atob, btoa, console, capture: sent,
  })
  const request = (body: object, headers: Record<string, string> = {}) => handler(new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer teacher-token', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }))
  return { request, sent, finish, meeting }
}

describe('Scheduled class push handler', () => {
  it('sends a scheduled announcement with the saved date and teacher timezone', async () => {
    const f = fixture()
    const response = await f.request({ kind: 'scheduled', id: 'meeting-1', timeZone: 'Asia/Kolkata' })
    expect(await response.json()).toMatchObject({ ok: true, sent: 1 })
    expect(f.sent[0].title).toContain('New class scheduled')
    expect(f.sent[0].body).toContain('Physics')
    expect(f.sent[0].body).toContain('4:15 pm')
    expect(f.sent[0].body).toContain('Asia/Kolkata')
    expect(f.sent[0].url).toBe('./?open=live')
  })

  it('rejects another teacher and skips a class that is not in the requested state', async () => {
    const other = fixture({ teacher: 'teacher-2' })
    expect((await other.request({ kind: 'scheduled', id: 'meeting-1' })).status).toBe(403)
    expect(other.sent).toHaveLength(0)
    const live = fixture({ state: 'live' })
    expect(await (await live.request({ kind: 'scheduled', id: 'meeting-1' })).json()).toMatchObject({ skipped: 'not-scheduled' })
    expect(live.sent).toHaveLength(0)
  })

  it('never posts to an address that is not a push service, even if one is already stored', async () => {
    for (const endpoint of ['https://evil.test/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com@evil.test/x', 'https://fcm.googleapis.com.evil.test/x', 'http://fcm.googleapis.com/x', 'not a url']) {
      const f = fixture({ endpoint })
      expect(await (await f.request({ kind: 'scheduled', id: 'meeting-1' })).json(), endpoint).toMatchObject({ sent: 0, pruned: 1 })
      expect(f.sent, endpoint).toHaveLength(0)
    }
    const apple = fixture({ endpoint: 'https://web.push.apple.com/abc' })
    expect(await (await apple.request({ kind: 'scheduled', id: 'meeting-1' })).json()).toMatchObject({ sent: 1 })
  })

  it('stops a teacher account that announces too often', async () => {
    const f = fixture({ throttled: true })
    expect((await f.request({ kind: 'scheduled', id: 'meeting-1' })).status).toBe(429)
    expect(f.sent).toHaveLength(0)
  })

  it('requires the scheduler secret, sends a due start alert, and finishes the lease', async () => {
    const job = { meeting_id: 'meeting-1', scheduled_start: '2030-06-01T10:45:00Z', lease_id: 'lease-1' }
    const f = fixture({ state: 'live', jobs: [job] })
    expect((await f.request({ kind: 'dispatch-due' })).status).toBe(401)
    const response = await f.request({ kind: 'dispatch-due' }, { 'x-scheduler-secret': 'test-scheduler-secret-at-least-32-characters' })
    expect(await response.json()).toMatchObject({ ok: true, processed: 1 })
    expect(f.sent[0].title).toContain('LIVE')
    expect(f.finish).toHaveBeenCalledWith({ p_meeting_id: 'meeting-1', p_lease_id: 'lease-1', p_success: true })
  })

  it('does not send a stale job after the class was rescheduled', async () => {
    const f = fixture({ state: 'live', jobs: [{ meeting_id: 'meeting-1', scheduled_start: '2030-06-01T09:45:00Z', lease_id: 'lease-1' }] })
    await f.request({ kind: 'dispatch-due' }, { 'x-scheduler-secret': 'test-scheduler-secret-at-least-32-characters' })
    expect(f.sent).toHaveLength(0)
    expect(f.finish).toHaveBeenCalledWith({ p_meeting_id: 'meeting-1', p_lease_id: 'lease-1', p_success: true })
  })

  it('limits idle function usage and signs short-lived scheduler proofs without exposing the Vault secret', () => {
    const cron = readFileSync('supabase/scheduled_alerts_cron.sql', 'utf8')
    const auth = readFileSync('supabase/migrations/20261210150000_scheduled_alert_signed_tokens.sql', 'utf8')
    const fn = readFileSync('supabase/functions/notify-students/index.ts', 'utf8')
    expect(cron).toContain('where exists (')
    expect(cron).toContain('m.expires_at > now()')
    expect(cron).toContain("extensions.hmac(")
    expect(cron).toContain("end_time < now() - interval '3 days'")
    expect(auth).toContain("bigint - 1")
    expect(auth).toContain('from public, anon, authenticated')
    expect(auth).toContain('to service_role')
    expect(fn).toContain("admin.rpc('validate_scheduled_alert_secret'")
    expect(fn).not.toContain("Deno.env.get('SCHEDULED_ALERTS_SECRET')")
  })

  it('keeps the queue and its claims private, reschedulable, and bounded to live classes', () => {
    const sql = readFileSync('supabase/migrations/20261210120000_scheduled_class_alerts.sql', 'utf8')
    expect(sql).toContain('enable row level security')
    expect(sql).toContain('revoke all on public.scheduled_class_alert_jobs from public, anon, authenticated')
    expect(sql).toContain('grant execute on function public.claim_scheduled_class_alerts() to service_role')
    expect(sql).toContain('for update of j skip locked limit 25')
    expect(sql).toContain('m.expires_at > now()')
    expect(sql).toContain('lease_id = p_lease_id')
    expect(sql).toContain('on delete cascade')
  })
})
