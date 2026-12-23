import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const server = vi.hoisted(() => ({
  listed: [] as unknown[],
  put: vi.fn<(id: string, body: Record<string, unknown>) => Promise<unknown>>(),
  dropped: vi.fn<(id: string) => Promise<boolean>>(),
}))
vi.mock('../http', () => ({
  listReminders: () => Promise.resolve({ reminders: server.listed }),
  putReminder: (id: string, body: Record<string, unknown>) => server.put(id, body),
  dropReminder: (id: string) => server.dropped(id),
}))
const { Reminders } = await import('./reminders.svelte')
const T0 = Date.UTC(2026, 10, 30, 12)
const MESSAGE = {
  id: 'msg1',
  seq: 4,
  at: T0 - 1000,
  author: 'user:lu',
  body: 'Read the draft\nby Friday',
  files: [],
} as never
const echo = (id: string, body: Record<string, unknown>) => Promise.resolve({ id, ...body, sentAt: null })
let reminders: InstanceType<typeof Reminders>
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  server.listed = []
  server.put.mockReset().mockImplementation(echo)
  server.dropped.mockReset().mockResolvedValue(true)
  reminders = new Reminders()
})
afterEach(() => {
  reminders.forget()
  vi.useRealTimers()
})
describe('a reminder set on a message', () => {
  test('is kept with its first line and listed as waiting, and setting it again moves the same one', async () => {
    expect(await reminders.add('c_1', MESSAGE, T0 + 60_000)).toBe(true)
    expect(reminders.waiting).toEqual([
      expect.objectContaining({ chat: 'c_1', message: 'msg1', line: 'Read the draft' }),
    ])
    const id = reminders.waiting[0]?.id
    await reminders.add('c_1', MESSAGE, T0 + 120_000)
    expect(reminders.waiting.map((one) => [one.id, one.at])).toEqual([[id, T0 + 120_000]])
    expect(server.put).toHaveBeenLastCalledWith(id, expect.objectContaining({ at: T0 + 120_000, seq: 4 }))
  })
  test('while the list is being read stays, and none of it reaches the next account', async () => {
    void reminders.load()
    await reminders.add('c_1', MESSAGE, T0 + 60_000)
    expect(reminders.waiting).toHaveLength(1)
    const late = reminders.add('c_1', MESSAGE, T0 + 120_000)
    reminders.forget()
    expect(await late).toBe(false)
    expect([reminders.list, server.put.mock.calls.length]).toEqual([[], 1])
  })
  test('the server refuses is taken back', async () => {
    server.put.mockResolvedValue(null)
    expect(await reminders.add('c_1', MESSAGE, T0 + 60_000)).toBe(false)
    expect(reminders.list).toEqual([])
  })
  test('cancelled is gone, and back when the server could not hear it', async () => {
    await reminders.add('c_1', MESSAGE, T0 + 60_000)
    const id = reminders.waiting[0]?.id ?? ''
    server.dropped.mockResolvedValueOnce(false)
    await reminders.cancel(id)
    expect(reminders.waiting).toHaveLength(1)
    await reminders.cancel(id)
    expect(reminders.list).toEqual([])
    expect(server.dropped).toHaveBeenCalledWith(id)
  })
})
describe('a reminder on this device', () => {
  test('rings once at its time, then waits no more', async () => {
    const ring = vi.fn()
    reminders.ringWith({ ring, leads: () => true })
    await reminders.add('c_1', MESSAGE, T0 + 30 * 60_000)
    vi.advanceTimersByTime(30 * 60_000 - 1)
    expect(ring).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(ring).toHaveBeenCalledTimes(1)
    expect(reminders.waiting).toEqual([])
    expect(reminders.went.map((one) => one.sentAt)).toEqual([T0 + 30 * 60_000])
    const [id, body] = server.put.mock.calls[0] ?? []
    server.listed = [{ id, ...body, sentAt: null }]
    await reminders.load()
    vi.advanceTimersByTime(60 * 60_000)
    expect(ring).toHaveBeenCalledTimes(1)
  })
  test('rings in one window only', async () => {
    const ring = vi.fn()
    reminders.ringWith({ ring, leads: () => false })
    await reminders.add('c_1', MESSAGE, T0 + 1000)
    vi.advanceTimersByTime(1000)
    expect(ring).not.toHaveBeenCalled()
  })
  test('is read from the server, skipping what is not one', async () => {
    server.listed = [
      { id: 'r1', chat: 'c_1', message: 'm', author: 'user:lu', seq: 1, line: 'x', at: T0 + 5, sentAt: null },
      { id: 'r2', chat: 'c_1', message: 'm', author: 'nobody', seq: 1, line: 'x', at: T0, sentAt: null },
      { id: 'r3', chat: 'c_1', message: 'm', author: 'user:lu', seq: 1, line: 'y', at: T0 - 5, sentAt: T0 - 5 },
    ]
    await reminders.load()
    expect(reminders.waiting.map((one) => one.id)).toEqual(['r1'])
    expect(reminders.went.map((one) => one.id)).toEqual(['r3'])
  })
})
