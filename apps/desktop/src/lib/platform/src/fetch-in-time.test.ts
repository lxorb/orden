import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { pass } from '../../../../test/effects/settle'
import { ANSWERS_WITHIN, CodeLate, LATE, SILENT_AT_MOST, codeInTime, fetchInTime, waited } from './timing'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function hanging(after: 'headers' | 'body') {
  vi.stubGlobal('fetch', (_request: Request, init: RequestInit) => {
    const signal = init.signal
    if (after === 'headers') {
      return new Promise((_done, refuse) => {
        signal?.addEventListener('abort', () => refuse(new DOMException('aborted', 'AbortError')))
      })
    }
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"half":'))
        signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')))
      },
    })
    return Promise.resolve(new Response(body, { status: 200 }))
  })
}
describe('a request to the account', () => {
  const how = {
    read: [SILENT_AT_MOST, {}],
    'quick write': [SILENT_AT_MOST, { method: 'POST' }, null],
    write: [ANSWERS_WITHIN, { method: 'POST' }],
  } as const
  test.each([
    ['read', 'headers'],
    ['read', 'body'],
    ['quick write', 'headers'],
    ['write', 'headers'],
    ['write', 'body'],
  ] as const)('that %ss and never finishes its %s is given up, as a network that is not there', async (kind, after) => {
    hanging(after)
    const [within, init, given] = how[kind]
    const asked = fetchInTime('https://orden.so/v2/spaces', init, given)
    const failed = expect(asked).rejects.toThrow(new TypeError(LATE))
    let over = false
    void asked.catch(() => (over = true))
    await pass(within - 1)
    expect(over).toBe(false)
    await pass(2)
    await failed
  })
  test('that reads for as long as something keeps coming is never given up', async () => {
    vi.stubGlobal('fetch', () => {
      let sent = 0
      const body = new ReadableStream({
        pull: async (to) => {
          await waited(SILENT_AT_MOST - 1000)
          if (++sent > 10) to.close()
          else to.enqueue(new TextEncoder().encode('a'))
        },
      })
      return Promise.resolve(new Response(body))
    })
    const asked = fetchInTime('https://orden.so/v2/spaces').then((one) => one.text())
    await pass(12 * SILENT_AT_MOST)
    expect(await asked).toBe('a'.repeat(10))
  })
  test('that answers is read whole, status and headers too', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response('{"ok":true}', { status: 201, headers: { 'x-orden-cursor': '7' } })),
    )
    const response = await fetchInTime(new Request('https://orden.so/v2/spaces'))
    expect(response.status).toBe(201)
    expect(response.headers.get('x-orden-cursor')).toBe('7')
    expect(await response.json()).toEqual({ ok: true })
  })
  test('says the version of the app beside what it says already, and nobody else is told', async () => {
    const told: (string | null)[][] = []
    vi.stubGlobal('fetch', (input: string | Request, init: RequestInit) => {
      const { headers } = new Request(input, init)
      told.push([headers.get('x-orden-app'), headers.get('authorization')])
      return Promise.resolve(new Response(null, { status: 204 }))
    })
    const headers = { authorization: 'Bearer one' }
    await fetchInTime('https://orden.so/v1/me', { headers })
    await fetchInTime(new Request('https://orden.so/v2/spaces/one/feed', { headers }))
    await fetchInTime('https://orden.so/i/face.webp')
    await fetchInTime('https://orden.so.example.com/v1/me', { headers })
    expect(told).toEqual([
      ['under test', 'Bearer one'],
      ['under test', 'Bearer one'],
      [null, null],
      [null, 'Bearer one'],
    ])
  })
  test('that answers with no body keeps none', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 204 })))
    const response = await fetchInTime(new Request('https://orden.so/v2/spaces'))
    expect(response.status).toBe(204)
  })
  test('called off by its caller is called off at once, not taken for a network gone', async () => {
    hanging('headers')
    const stop = new AbortController()
    const asked = fetchInTime('https://api.pwnedpasswords.com/range/ABCDE', { signal: stop.signal })
    const failed = expect(asked).rejects.toThrow(DOMException)
    stop.abort(new DOMException('aborted', 'AbortError'))
    await failed
  })
})
describe('a part of the app', () => {
  test('that never arrives is given up once no code has come for a while, whatever else is asked for', async () => {
    let came: (name: string) => void = () => undefined
    vi.stubGlobal(
      'PerformanceObserver',
      class {
        constructor(heard: (list: { getEntries: () => { name: string }[] }) => void) {
          came = (name) => heard({ getEntries: () => [{ name }] })
        }
        observe = () => undefined
        disconnect = () => undefined
      },
    )
    const loading = expect(codeInTime(new Promise(() => undefined))).rejects.toThrow(CodeLate)
    let over = false
    void loading.then(() => (over = true))
    await pass(SILENT_AT_MOST - 1)
    came('https://orden.so/assets/words-a1.js')
    await pass(SILENT_AT_MOST - 1)
    expect(over).toBe(false)
    came('https://orden.so/v1/shared')
    await pass(2)
    await loading
  })
  test('is given up although parts already here are asked for again and again', async () => {
    const told = vi.fn()
    void codeInTime(new Promise(() => undefined)).catch((error: unknown) => void told(error instanceof CodeLate))
    for (let at = 0; at < SILENT_AT_MOST; at += 5_000) {
      await codeInTime(Promise.resolve('here already'))
      await pass(5_000)
    }
    expect(told).toHaveBeenCalledExactlyOnceWith(true)
  })
  test('is given the whole while again when the page stood still meanwhile', async () => {
    let over = false
    const loading = expect(codeInTime(new Promise(() => undefined))).rejects.toThrow(CodeLate)
    void loading.then(() => (over = true))
    await pass(SILENT_AT_MOST - 1)
    vi.setSystemTime(Date.now() + 3_600_000)
    await pass(SILENT_AT_MOST)
    expect(over).toBe(false)
    await pass(1)
    await loading
  })
})
