import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { note } from '../src/sync-server/src/failed'
import type { EmailSender } from '../src/sync-server/src/types'
import { call, signIn, testEnv, type TestEnv, logged } from './harness'

let env: TestEnv
beforeEach(() => {
  env = testEnv()
})
afterEach(() => vi.restoreAllMocks())
function breakTheStore(): void {
  env.db.exec('drop table spaces')
}
describe('a route that throws', () => {
  test('answers JSON with the field every other refusal here uses', async () => {
    const token = await signIn(env, 'a@b.dev')
    breakTheStore()
    let status = 0
    let said: unknown = null
    await logged(async () => {
      const response = await call(env, '/v1/spaces', { token })
      status = response.status
      said = response.json.error
    })
    expect(status).toBe(500)
    expect(said).toBe('something went wrong here - try again')
  })
  test('writes down the route and what the error said', async () => {
    const token = await signIn(env, 'a@b.dev')
    breakTheStore()
    const lines = await logged(() => call(env, '/v1/spaces', { token }))
    expect(lines).toHaveLength(1)
    const written = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>
    expect(written.failed).toBe('GET /v1/spaces')
    expect(String(written.said)).toContain('spaces')
  })
  test('names the request in both halves, so a report and a log line meet', async () => {
    const token = await signIn(env, 'a@b.dev')
    breakTheStore()
    let answered: unknown = null
    const lines = await logged(async () => {
      const response = await call(env, '/v1/spaces', {
        token,
        headers: { 'cf-ray': '8f2c1d4e5a6b7c8d-ZRH' },
      })
      answered = (response.json as { id?: unknown }).id
    })
    expect(answered).toBe('8f2c1d4e5a6b7c8d-ZRH')
    expect((JSON.parse(lines[0] ?? '{}') as { id?: unknown }).id).toBe('8f2c1d4e5a6b7c8d-ZRH')
  })
})
describe('what is never written down', () => {
  test('keeps an address out of the log, even when a provider quotes it back', async () => {
    const refusing: EmailSender = {
      send: () => Promise.reject(new Error('550 no mailbox for someone@example.com')),
    }
    env = testEnv({ MAIL_FROM: 'Orden <nib@nibeditor.com>', EMAIL: refusing })
    const lines = await logged(() => call(env, '/v1/auth/code', { body: { email: 'someone@example.com' } }))
    expect(lines).toHaveLength(1)
    expect(lines[0]).not.toContain('someone@example.com')
    expect(lines[0]).toContain('<address>')
    expect(lines[0]).toContain('550 no mailbox')
  })
  test('names the route and not what was asked of it', async () => {
    const token = await signIn(env, 'a@b.dev')
    env.db.exec('drop table notes')
    const lines = await logged(() => call(env, '/v1/shared/of-ada/file', { token, body: { src: 'Diagnosis.pdf' } }))
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ failed: 'POST /v1/shared/:noteId/file' })
    expect(lines[0]).not.toMatch(/of-ada|Diagnosis/)
  })
  test.each([
    ['Unexpected token \'D\', "Dear "Ada", I" is not valid JSON', "Unexpected token 'D', <words> is not valid JSON"],
    ['could not reach https://example.com/a?b=c now', 'could not reach <link> now'],
    ['refused 203.0.113.7 and 2001:db8::8a2e:370:7334', 'refused <ip> and <ip>'],
    ['mend stopped at 12:30:05, version 0.13.1', 'mend stopped at 12:30:05, version 0.13.1'],
  ])('%s', async (said, written) => {
    const [line] = await logged(async () => {
      await Promise.resolve()
      note('test', new Error(said), null)
    })
    expect(JSON.parse(line ?? '{}')).toMatchObject({ said: written })
  })
})
