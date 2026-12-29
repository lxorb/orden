import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { opened, sealed } from '../src/sync-server/src/ai-key'
import { call, pastGuest, signIn, testEnv, type TestEnv } from './harness'

const SECRET = 'a secret nobody in this repository knows'
const KEY = 'sk-proj-abcdefghijklmnopqrstuvwxyz-4f2a'
const TURBO = '@cf/openai/whisper-large-v3-turbo'
const WHISPER = '@cf/openai/whisper'
let env: TestEnv
let token: string
beforeEach(async () => {
  env = testEnv({ OPENAI_KEY_SECRET: SECRET })
  token = await signIn(env, 'a@b.dev')
})
afterEach(() => vi.unstubAllGlobals())
const put = (key: string, as = token) => call(env, '/v1/ask/key', { method: 'PUT', token: as, body: { key } })
const settings = (as = token) => call(env, '/v1/settings', { token: as })
const stored = () =>
  env.db.prepare('select id, openai_key as key, openai_key_tail as tail from users').get() as {
    id: string
    key: string | null
    tail: string | null
  }
const openedKey = () => opened(SECRET, stored().id, stored().key ?? '')
describe('a key at rest', () => {
  test('opens for its account, and two identical keys do not look identical', async () => {
    const boxes = [await sealed(SECRET, 'u1', KEY), await sealed(SECRET, 'u1', KEY)]
    expect(boxes[0]).not.toBe(boxes[1])
    for (const box of boxes) {
      expect(box).not.toContain(KEY)
      expect(await opened(SECRET, 'u1', box)).toBe(KEY)
    }
  })
  test('will not open under another account, another secret or with its bytes edited', async () => {
    const box = await sealed(SECRET, 'u1', KEY)
    const [version, nonce, body = ''] = box.split('.')
    expect(await opened(SECRET, 'u2', box)).toBeNull()
    expect(await opened('something else', 'u1', box)).toBeNull()
    for (const edited of [`${version}.${nonce}.${body.slice(0, -4)}AAAA`, `2.${nonce}.${body}`, 'nonsense']) {
      expect(await opened(SECRET, 'u1', edited), edited).toBeNull()
    }
  })
})
describe('the key of an account', () => {
  test('is kept sealed and trimmed, and only its last four characters are ever answered', async () => {
    expect((await settings()).json.key).toEqual({ set: false, tail: '' })
    const kept = await put(`  ${KEY}\n`)
    expect([kept.status, kept.json]).toEqual([200, { set: true, tail: '4f2a' }])
    expect(stored().key).not.toContain('sk-')
    expect(await openedKey()).toBe(KEY)
    const { json, text } = await settings()
    expect(json.key).toEqual({ set: true, tail: '4f2a' })
    expect(text).not.toContain('sk-')
  })
  test('is replaced by the next one, and gone once it is taken away', async () => {
    await put(KEY)
    expect((await put('sk-proj-something-completely-else-9999')).json).toEqual({ set: true, tail: '9999' })
    expect(await openedKey()).toBe('sk-proj-something-completely-else-9999')
    expect((await call(env, '/v1/ask/key', { method: 'DELETE', token })).json).toEqual({ set: false, tail: '' })
    expect(stored()).toMatchObject({ key: null, tail: null })
    expect((await settings()).json.key).toEqual({ set: false, tail: '' })
  })
  test('is refused when it is no key, and where the server has no secret to seal it with', async () => {
    for (const wrong of ['', 'sk-short', `${KEY} ${KEY}`]) expect((await put(wrong)).status, wrong).toBe(400)
    delete env.OPENAI_KEY_SECRET
    const answer = await put(KEY)
    expect([answer.status, answer.json.error]).toEqual([503, 'this server cannot keep a key yet'])
    expect(stored().key).toBeNull()
  })
  test('is not for a guest to set, read or take away', async () => {
    const space = (await call(env, '/v1/spaces', { token })).json.spaces[0]?.id ?? ''
    const guest = (await pastGuest(env, space, 'read')).token
    expect((await put(KEY, guest)).status).toBe(403)
    expect((await call(env, '/v1/ask/key', { method: 'DELETE', token: guest })).status).toBe(403)
    expect((await settings(guest)).status).toBe(403)
  })
})
describe('what the microphone heard', () => {
  function wav(seconds: number): Uint8Array {
    const file = new Uint8Array(44 + seconds * 32_000)
    file.set(new TextEncoder().encode('RIFF    WAVE'))
    new DataView(file.buffer).setUint32(28, 32_000, true)
    return file
  }
  const heard = (body: BodyInit = wav(1), { query = '', as = token, headers = {} } = {}) =>
    call(env, `/v1/ask/heard${query}`, {
      method: 'POST',
      token: as,
      raw: body,
      headers: { 'content-type': 'audio/wav', ...headers },
    })
  function workersAi(answers: Record<string, unknown>) {
    const asked: { model: string; input: { audio?: unknown; initial_prompt?: unknown } }[] = []
    env.AI = {
      run(model: string, input: unknown) {
        asked.push({ model, input: input as (typeof asked)[number]['input'] })
        return model in answers ? Promise.resolve(answers[model]) : Promise.reject(new Error('no such model'))
      },
    }
    return asked
  }
  function openAi(answer: (model: unknown) => Response | Promise<Response>) {
    const asked: unknown[] = []
    vi.stubGlobal('fetch', async (url: string, options: { body: FormData }) => {
      expect(url).toBe('https://api.openai.com/v1/audio/transcriptions')
      asked.push(options.body.get('model'))
      return await answer(options.body.get('model'))
    })
    return asked
  }
  test('is heard by Workers AI first, with its language, and nothing leaves for OpenAI', async () => {
    await put(KEY)
    const near = workersAi({ [TURBO]: { text: ' Guten Morgen ', transcription_info: { language: 'de' } } })
    const far = openAi(() => new Response('never asked'))
    const { status, json } = await heard()
    expect([status, json]).toEqual([200, { said: 'Guten Morgen', language: 'de' }])
    expect(near).toEqual([{ model: TURBO, input: { audio: expect.any(String) } }])
    expect(far).toEqual([])
  })
  test('falls to the older Whisper, which takes its audio as numbers', async () => {
    const near = workersAi({ [WHISPER]: { text: 'next one' } })
    expect((await heard()).json).toEqual({ said: 'next one', language: '' })
    expect(near.map((one) => one.model)).toEqual([TURBO, WHISPER])
    expect(Array.isArray(near[1]?.input.audio)).toBe(true)
  })
  test('spends the key only where the near models heard nothing, on the first model the account has', async () => {
    await put(KEY)
    const near = workersAi({ [TURBO]: { text: '   ' }, [WHISPER]: {} })
    const far = openAi((model) =>
      model === 'whisper-1' ? new Response('next\n') : new Response('no', { status: 404 }),
    )
    expect((await heard()).json.said).toBe('next')
    expect(near).toHaveLength(2)
    expect(far).toEqual(['gpt-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'])
  })
  test('is null where a model heard no word, and an error where none could be asked', async () => {
    const nothing = [200, { said: null, language: '' }]
    const nobody = [503, {}]
    const answer = async () => {
      const { status, json } = await heard()
      return [status, json]
    }
    expect(await answer()).toEqual(nobody)
    workersAi({ [TURBO]: {} })
    expect(await answer()).toEqual(nobody)
    await put(KEY)
    openAi(() => new Response('', { status: 500 }))
    expect(await answer()).toEqual(nobody)
    openAi(() => Promise.reject(new TypeError('fetch failed')))
    expect(await answer()).toEqual(nobody)
    openAi(() => new Response('\n'))
    expect(await answer()).toEqual(nothing)
    openAi(() => new Response('', { status: 500 }))
    workersAi({ [TURBO]: { text: '   ' } })
    expect(await answer()).toEqual(nothing)
  })
  test('leans on the words hoped for, and on no more than 300 characters of them', async () => {
    const near = workersAi({ [TURBO]: { text: 'next' } })
    const piece = (like: string) => {
      const form = new FormData()
      form.append('wav', new Blob([new Uint8Array(wav(1))], { type: 'audio/wav' }))
      form.append('like', like)
      return call(env, '/v1/ask/heard', { method: 'POST', token, raw: form })
    }
    expect((await piece('next, back, close')).status).toBe(200)
    await piece('x'.repeat(900))
    await heard(wav(1), { query: '?piece=1&like=an%20older%20app' })
    expect(near.map((one) => one.input.initial_prompt)).toEqual(['next, back, close', 'x'.repeat(300), 'an older app'])
    expect(near[0]?.input.audio).toBe(near[2]?.input.audio)
  })
  test('is refused unheard when it is silence, too long, too large, too often or from nobody', async () => {
    const near = workersAi({ [TURBO]: { text: 'heard' } })
    expect((await heard(wav(110))).status).toBe(200)
    expect((await heard(new Uint8Array())).status).toBe(400)
    const long = await heard(wav(121))
    expect([long.status, long.json.error]).toEqual([413, 'that piece is too long'])
    expect((await heard(wav(1), { headers: { 'content-length': String(9 * 1024 * 1024) } })).status).toBe(413)
    expect((await heard(wav(1), { as: 'not-a-session' })).status).toBe(401)
    env.db
      .prepare(
        `insert into limits (scope, key, count, until) values ('said', ?, 600, ?)
         on conflict (scope, key) do update set count = excluded.count`,
      )
      .run(stored().id, Date.now() + 60 * 60 * 1000)
    expect((await heard()).status).toBe(429)
    expect(near).toHaveLength(1)
  })
})
