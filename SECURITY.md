# Security policy

Aadeeksha holds attendance, fee and contact records for real students, so security reports are
handled privately and fixed quickly.

## Report a vulnerability

Email the owner directly: **vinay.sanjaysoni@gmail.com**. Include what you found, how to reproduce
it, and the URL or screen it affects. Please give up to 7 days for a first reply before any wider
disclosure.

Do **not** open a public issue for anything exploitable, and never post a working login, a magic
link, a device token, a student's details or any key in an issue, a chat or a screenshot.

## What counts

- Any way for a student to read another batch's data, or for an anonymous visitor to read anything.
- Any way to redeem, guess or reuse a magic link, or to act as a teacher without their session.
- Uploads that bypass the private `student_notes` bucket's MIME allowlist or size limit.
- Leaked credentials: the service-role key, VAPID private key, a database password, or a real
  teacher's session.

The threat model, the checks the project is verified against and the history of findings are in
[`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md). `tests/security.test.ts` fails the build if a
login ever appears in the documentation.

## Public by design

The Supabase **anon key** and project URL are public values: every write is authorised by row-level
security, never by that key. Publishing them is not a vulnerability.
