import { frame, unframe } from '@orden/sync-core'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { PassingPieceIn } from '../../crate/src/api'
import { get, put, scan } from './store'

interface Calls {
  made: { command: string; args: unknown }[]
  answer: unknown
  pieces: Uint8Array[]
}
const calls = vi.hoisted((): Calls => ({ made: [], answer: null, pieces: [] }))
vi.mock('../../crate/src/native', () => ({
  invoke: (command: string, args: unknown) => {
    calls.made.push({ command, args })
    return Promise.resolve(calls.pieces.shift() ?? calls.answer)
  },
}))
const { bytesOf, openNative } = await import('./native-sync-store')
type Sent = PassingPieceIn & { bytes: Uint8Array }
const written = () => calls.made.filter((one) => one.command === 'sync_store_write').map((one) => one.args as Sent)
const joined = (sent: readonly Sent[]) => Uint8Array.from(Buffer.concat(sent.map(({ bytes }) => bytes)))
const answer = (bytes: Uint8Array, more = 0) =>
  Uint8Array.from(Buffer.concat([new Uint8Array([more >>> 24, more >>> 16, more >>> 8, more]), bytes]))
beforeEach(() => {
  calls.made = []
})
const opened = { device: 'd', wasClean: true, schema: 1, recovered: false }
describe('an answer from the crate', () => {
  test('is bytes however the platform delivered it', () => {
    const bytes = frame([new Uint8Array([5, 6])])
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    for (const delivered of [bytes, buffer, [...bytes]]) {
      expect(unframe(bytesOf(delivered))).toEqual([new Uint8Array([5, 6])])
    }
    expect(() => bytesOf('text')).toThrow('not bytes')
    expect(() => bytesOf([256])).toThrow('not bytes')
  })
})
describe('the native store', () => {
  test('opens through the crate and says what it found', async () => {
    calls.answer = opened
    const store = await openNative('account')
    expect(store.opened).toEqual(opened)
    expect(calls.made).toEqual([{ command: 'sync_store_open', args: { account: 'account', lead: false } }])
  })
  test('sends a batch as one envelope of bytes', async () => {
    calls.answer = opened
    const store = await openNative('account')
    calls.answer = [1]
    const row = {
      id: 'n',
      remote: new Uint8Array([4]),
      remote_sv: new Uint8Array(),
      device: null,
      at: 1,
    }
    const counts = await store.write([put('held', row)])
    expect(counts).toEqual([1])
    const sent = written()
    expect(sent.map(({ write, from }) => [write, from])).toEqual([[1, 0]])
    expect(unframe(joined(sent))).toEqual({ changes: [{ t: 'put', table: 'held', row }], lasts: false })
    await store.write([put('held', row)], true)
    expect(unframe(joined(written().slice(1)))).toMatchObject({ lasts: true })
  })
  test('sends and hears a space of any size in messages of one size', async () => {
    calls.answer = opened
    const store = await openNative('account')
    const rows = Array.from({ length: 10_001 }, (_, at) => ({
      op_id: `o${at}`,
      space_id: 's',
      op: new Uint8Array(1000).fill(at),
      seen: 0,
      made_at: at,
    }))
    calls.answer = rows.map(() => 1)
    await store.write(rows.map((row) => put('outbox', row)))
    const sent = written()
    expect(sent.length).toBeGreaterThan(1)
    const most = Math.max(...sent.map(({ bytes }) => bytes.length))
    expect(most).toBeLessThanOrEqual(4 * 1024 * 1024)
    expect(new Set(sent.map(({ claim, write, size }) => `${claim} ${write} ${size}`)).size).toBe(1)
    expect(sent.map(({ from }) => from)).toEqual(sent.map((_, at) => at * most))
    const batch = frame({ changes: rows.map((row) => put('outbox', row)), lasts: false })
    expect(Buffer.from(batch).equals(joined(sent))).toBe(true)

    const whole = frame([rows])
    const cut = [0, 1, 2, 3]
    calls.pieces = cut.map((at) =>
      answer(whole.subarray(at * most, at < 3 ? (at + 1) * most : undefined), (at + 1) % 4),
    )
    expect(Buffer.from(frame(await store.read([scan('outbox')]))).equals(whole)).toBe(true)
    expect(calls.made.slice(-3)).toEqual([1, 2, 3].map((more) => ({ command: 'sync_store_read_on', args: { more } })))
  })
  test('checks every answer against its question', async () => {
    calls.answer = opened
    const store = await openNative('account')
    calls.answer = answer(frame([{ hash: 'h', state: 'here' }, [{ key: 'device', value: 'd' }]]))
    const [file, meta] = await store.read([get('files', 'h'), scan('meta')])
    expect(file).toEqual({ hash: 'h', state: 'here' })
    expect(meta).toEqual([{ key: 'device', value: 'd' }])
    calls.answer = answer(frame([{ hash: 'h', state: 3 }]))
    await expect(store.read([get('files', 'h')])).rejects.toThrow('files.state')
    calls.answer = answer(frame([]))
    await expect(store.read([get('files', 'h')])).rejects.toThrow('odd read')
    for (const odd of [new Uint8Array([9, 9, 9]), answer(new Uint8Array([9, 9, 9]))]) {
      calls.answer = odd
      await expect(store.read([get('files', 'h')])).rejects.toThrow('odd read')
    }
  })
  test('refuses a batch before it reaches the crate', async () => {
    calls.answer = opened
    const store = await openNative('account')
    const bad = put('files', { hash: 'h', state: 3 as unknown as string })
    await expect(store.write([bad])).rejects.toThrow('files.state')
    expect(calls.made.map((one) => one.command)).toEqual(['sync_store_open'])
  })
})
