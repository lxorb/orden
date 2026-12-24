import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { eraseAccount } from '../src/sync-server-engine/src/api'
import { tellReporters } from '../src/sync-server-feedback/src/api'
import { type Env, fixedMessage, nextTry, sendLetters, type User } from '../src/sync-server/src/api'
import { call, signIn, type TestEnv, testEnv } from './harness'

const REPO = 'lxorb/orden-feedback'
const READER = 'reader@example.com'
const BEFORE = '2027-01-01T10:00:00Z'
const TAGGED = '2027-01-02T10:00:00Z'
const AFTER = '2027-01-03T10:00:00Z'
const RELEASE = {
  tag_name: 'v0.24.0',
  html_url: 'https://github.com/lxorb/orden/releases/tag/v0.24.0',
  created_at: TAGGED,
  published_at: '2027-01-04T10:00:00Z',
}
interface Issue {
  number: number
  state: string
  state_reason: string | null
  closed_at: string | null
}
type EmailSender = NonNullable<Env['EMAIL']>
type Mail = Parameters<EmailSender['send']>[0]
let env: TestEnv
let issues: Issue[]
let mails: Mail[]
let release: typeof RELEASE | null
let refusing: boolean
let toGithub: string[]
beforeEach(() => {
  issues = []
  mails = []
  release = RELEASE
  refusing = false
  toGithub = []
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    toGithub.push(url + JSON.stringify(init))
    const path = new URL(url).pathname
    if (path === '/repos/lxorb/orden/releases/latest') {
      return Promise.resolve(release ? Response.json(release) : new Response('{}', { status: 403 }))
    }
    if (init?.method === 'POST') {
      const issue = { number: issues.length + 1, state: 'open', state_reason: null, closed_at: null }
      issues.push(issue)
      return Promise.resolve(Response.json({ ...issue, html_url: 'x', node_id: 'n' }, { status: 201 }))
    }
    const issue = issues.find((one) => path === `/repos/${REPO}/issues/${String(one.number)}`)
    return Promise.resolve(issue ? Response.json(issue) : new Response('{}', { status: 404 }))
  })
  env = testEnv({ FEEDBACK_REPO: REPO, GITHUB_FEEDBACK_TOKEN: 'token' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  env.close()
})
async function report(given: { token?: string; text?: string; version?: string } = {}) {
  const { token, text = 'The tab strip lost its line.', version = '0.23.5' } = given
  const body = { text, version, platform: 'linux', log: 'a line' }
  const answer = await call(env, '/v1/feedback', { body, ...(token ? { token } : {}) })
  expect(answer.status).toBe(200)
}
function close(number: number, closed_at = BEFORE, state_reason = 'completed') {
  Object.assign(issues[number - 1] ?? {}, { state: 'closed', state_reason, closed_at })
}
const EMAIL: EmailSender = {
  send(mail) {
    if (refusing) return Promise.reject(new Error('refused'))
    mails.push(mail)
    return Promise.resolve({})
  },
}
const tell = () => tellReporters({ ...env, EMAIL, MAIL_FROM: 'Orden <orden@example.com>' })
describe('a report that is fixed and released', () => {
  test('is told once to the account that sent it, however often it is looked at', async () => {
    await report({ token: await signIn(env, READER) })
    close(1)
    await Promise.all([tell(), tell()])
    await tell()
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ to: READER, subject: 'Your Orden report is fixed' })
    expect(mails[0]?.text).toContain('This is fixed in Orden 0.24.0.')
    expect(mails[0]?.text).toContain(RELEASE.html_url)
  })
  test('is told for every report, to each who sent one', async () => {
    const token = await signIn(env, READER)
    await report({ token })
    await report({ token })
    await report({ token: await signIn(env, 'other@example.com') })
    for (const number of [1, 2, 3]) close(number)
    await tell()
    expect(mails.map((one) => one.to).sort()).toEqual(['other@example.com', READER, READER])
  })
  test('waits for the release after the one it missed, though that one was published later', async () => {
    await report({ token: await signIn(env, READER) })
    close(1, AFTER)
    await tell()
    expect(mails).toEqual([])
    release = { ...RELEASE, tag_name: 'v0.24.1', created_at: '2027-01-05T10:00:00Z' }
    await tell()
    expect(mails[0]?.text).toContain('Orden 0.24.1')
  })
  test('is not told where the release cannot be read, and is the next day', async () => {
    await report({ token: await signIn(env, READER) })
    close(1)
    release = null
    await tell()
    expect(mails).toEqual([])
    release = RELEASE
    await tell()
    expect(mails).toHaveLength(1)
  })
  test('is told later where the mail was refused, and the log names neither person nor words', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await report({ token: await signIn(env, READER) })
    close(1)
    refusing = true
    await tell()
    refusing = false
    await tell()
    expect(mails).toEqual([])
    const sending = { ...env, EMAIL, MAIL_FROM: 'Orden <orden@example.com>' }
    for (const tries of [0, 5]) await sendLetters(sending, nextTry(Date.now(), tries))
    expect(mails.map((one) => one.to)).toEqual([READER])
    expect(said).toHaveBeenCalledOnce()
    expect(JSON.stringify(said.mock.calls)).not.toMatch(/reader@|tab strip/)
    said.mockRestore()
  })
  test('waits for the next day where the day has no mail left', async () => {
    await report({ token: await signIn(env, READER) })
    close(1)
    env.db
      .prepare("insert into limits (scope, key, count, until) values ('mail-sent', 'x', 900, ?)")
      .run(Date.now() + 1e6)
    await tell()
    expect(mails).toEqual([])
    env.db.prepare("delete from limits where key = 'x'").run()
    await tell()
    expect(mails).toHaveLength(1)
  })
})
describe('nobody is mailed', () => {
  test('about a report still open, not planned or closed as a duplicate', async () => {
    const token = await signIn(env, READER)
    for (let one = 0; one < 3; one++) await report({ token })
    close(2, BEFORE, 'not_planned')
    close(3, BEFORE, 'duplicate')
    await tell()
    expect(mails).toEqual([])
  })
  test('about a report sent signed out', async () => {
    await report()
    close(1)
    await tell()
    expect(mails).toEqual([])
  })
  test('on the first run about reports from an Orden that promised no mail', async () => {
    const token = await signIn(env, READER)
    const old = ['0.17.0', '0.23.4', '0.23.5-2617', '', 'web']
    for (const version of old) await report({ token, version })
    old.forEach((_, at) => close(at + 1))
    await tell()
    expect(mails).toEqual([])
  })
  test('once the account is deleted', async () => {
    await report({ token: await signIn(env, READER) })
    close(1)
    await eraseAccount(env, env.db.prepare('select * from users').get() as User)
    await tell()
    expect(mails).toEqual([])
  })
})
test('GitHub is never told an address', async () => {
  await report({ token: await signIn(env, READER) })
  close(1)
  await tell()
  expect(toGithub.length).toBeGreaterThan(2)
  expect(toGithub.join('\n')).not.toContain('reader@')
})
describe('the mail quotes the report', () => {
  const made = (text: string) => fixedMessage(text, '0.24.0', RELEASE.html_url)
  test('on its first line, with no line break, control or markup of its own', () => {
    const mail = made('Broken\r\nBcc: a@b.c\u0000\u202e <img src=x> & "so"')
    expect(mail.subject).toBe('Your Orden report is fixed')
    expect(mail.text.split('\n')[0]).toBe('You wrote to us: “Broken Bcc: a@b.c <img src=x> & "so"”')
    expect(mail.html).not.toContain('<img')
    expect(mail.html).toContain('&lt;img src=x&gt; &amp;')
  })
  test('up to 120 characters, never half of one', () => {
    expect(made('x'.repeat(120)).text).toContain(`“${'x'.repeat(120)}”`)
    expect(made('😀'.repeat(200)).text.split('\n')[0]).toBe(`You wrote to us: “${'😀'.repeat(119)}…”`)
  })
})
