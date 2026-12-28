import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test, vi } from 'vitest'

interface Who {
  me: string | null
  user: { id: string } | null
}
const state = vi.hoisted(() => {
  const account: Who = { me: 't', user: { id: 'u' } }
  const puts: unknown[] = []
  return {
    account,
    puts,
    signed: (): void => undefined,
    put: (..._args: unknown[]): Promise<unknown> => new Promise(() => undefined),
  }
})
vi.mock('../../accounts/src/api', () => ({
  account: state.account,
  api: {
    putBlob: (...args: unknown[]) => {
      state.puts.push(args[1])
      return state.put(...args)
    },
  },
  whenSignedIn: (run: () => void) => {
    state.signed = run
    if (state.account.me) run()
  },
}))
const bytes = (fill: number) => new Uint8Array([fill, fill, fill]).buffer
const owed = (hash: string, fill = 1) => ({ hash, type: 'image/png', bytes: bytes(fill), whose: 'u' })
const fresh = async () => {
  vi.resetModules()
  return {
    owing: await import('./pictures-owed'),
    platform: await import('../../platform/src/images'),
    api: await import('../../accounts/src/api'),
  }
}
const started = async () => {
  const all = await fresh()
  await all.owing.carryOwed()
  return all
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
const putsOf = (hash: string) => state.puts.filter((one) => one === hash).length
afterEach(() => {
  vi.useRealTimers()
  state.put = () => new Promise(() => undefined)
  state.puts = []
  state.account.me = 't'
  state.account.user = { id: 'u' }
})
describe('a picture inserted while signed in', () => {
  test('is drawn from this device while its upload has not answered', async () => {
    const { owing, platform } = await fresh()
    const hash = 'a1'.repeat(32)
    const kept = owing.owe(owed(hash))
    expect(platform.imageUrl(`https://orden.so/i/${hash}.png`)).toMatch(/^blob:/)
    await kept
    await settled()
    expect(putsOf(hash)).toBe(1)
    expect(platform.pictureNote(platform.imageUrl(`https://orden.so/i/${hash}.png`))).toBeNull()
  })
  test('is tried again after a failed upload, with a quiet note on it until it lands', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { owing, platform } = await started()
    const hash = 'b2'.repeat(32)
    const address = `https://orden.so/i/${hash}.png`
    state.put = () => Promise.reject(new Error('Failed to fetch'))
    await owing.owe(owed(hash))
    await vi.advanceTimersByTimeAsync(0)
    const shown = platform.imageUrl(address)
    expect(shown).toMatch(/^blob:/)
    expect(platform.pictureNote(shown)).toBe(owing.NOT_YET)
    state.put = () => Promise.resolve({ hash, stored: true })
    await vi.advanceTimersByTimeAsync(3_000)
    expect(putsOf(hash)).toBe(2)
    expect(platform.pictureNote(shown)).toBeNull()
    expect(platform.imageUrl(address)).toBe(shown)
    const again = await fresh()
    await again.owing.carryOwed()
    expect(again.platform.heldPicture(address)).toBeNull()
  })
  test('whose retry fell while signed out is tried again on signing in', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { owing, platform } = await started()
    const hash = '18'.repeat(32)
    state.put = () => Promise.reject(new Error('Failed to fetch'))
    await (
      await owing.owe(owed(hash))
    )?.landed
    state.account.me = null
    await vi.advanceTimersByTimeAsync(600_000)
    const puts = putsOf(hash)
    state.put = () => Promise.resolve({ hash, stored: true })
    state.account.me = 'again'
    state.signed()
    await vi.waitFor(() => expect(putsOf(hash)).toBe(puts + 1))
    await vi.waitFor(() => expect(platform.pictureNote(platform.imageUrl(`/i/${hash}.png`))).toBeNull())
  })
  test('says the storage is full when the account turns it down for space', async () => {
    const { owing, platform, api } = await fresh()
    const hash = 'c3'.repeat(32)
    state.put = () => Promise.reject(new api.ApiError(507, 'out of space'))
    await owing.owe(owed(hash))
    await settled()
    expect(platform.pictureNote(platform.imageUrl(`/i/${hash}.png`))).toBe(owing.FULL)
  })
  test('is still drawn and still owed after the app starts again before it was uploaded', async () => {
    const first = await fresh()
    const hash = 'd4'.repeat(32)
    await first.owing.owe(owed(hash, 7))
    await settled()
    const puts = putsOf(hash)
    const next = await fresh()
    let moved = 0
    next.platform.onPicturesMoved(() => moved++)
    expect(next.platform.heldPicture(`https://orden.so/i/${hash}.png`)).toBeNull()
    await next.owing.carryOwed()
    expect(next.platform.heldPicture(`https://orden.so/i/${hash}.png`)).toMatch(/^blob:/)
    expect(moved).toBeGreaterThan(0)
    expect(putsOf(hash)).toBeGreaterThan(puts)
  })
  test('is still drawn after a start on which reading it took longer than a new one may wait for the disk', async () => {
    const hash = '3a'.repeat(32)
    await (await fresh()).owing.owe(owed(hash))
    const { owing, platform } = await fresh()
    state.put = () => Promise.reject(new Error('Failed to fetch'))
    let slow = true
    const reading = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function* (this: IDBObjectStore) {
      while (slow) yield this.count()
      const row: IDBRequest<unknown> = this.get(hash)
      yield row
      return [row.result]
    } as never)
    try {
      const read = owing.carryOwed()
      const answers: unknown[] = []
      void owing.owe(owed('4b'.repeat(32))).then((held) => answers.push(held))
      await vi.waitFor(() => expect(answers).toEqual([null]))
      slow = false
      await read
      expect(platform.heldPicture(`https://orden.so/i/${hash}.png`)).toMatch(/^blob:/)
    } finally {
      slow = false
      reading.mockRestore()
    }
  })
  test.each([
    ['never answers', () => ({}) as IDBOpenDBRequest],
    [
      'refuses it',
      () => {
        throw new Error('no room')
      },
    ],
  ])('is held once the account has it, and not before, where the disk %s', async (_, open) => {
    const { owing } = await fresh()
    const hash = '29'.repeat(32)
    const opening = vi.spyOn(indexedDB, 'open').mockImplementation(open)
    const lands: ((value: unknown) => void)[] = []
    state.put = () => new Promise((resolve) => lands.push(resolve))
    const answers: unknown[] = []
    try {
      void owing.owe(owed(hash)).then((held) => answers.push(held))
      await vi.waitFor(() => expect(putsOf(hash)).toBe(1))
      await settled()
      expect(answers).toEqual([])
      for (const land of lands) land({ hash, stored: true })
      await vi.waitFor(() => expect(answers).toEqual([{ landed: expect.any(Promise) }]))
    } finally {
      opening.mockRestore()
    }
  })
  test('waits for its own account, not whoever signs in next', async () => {
    const { owing } = await fresh()
    state.account.user = { id: 'someone else' }
    await owing.owe(owed('e5'.repeat(32)))
    await settled()
    expect(putsOf('e5'.repeat(32))).toBe(0)
  })
})
describe('a picture an agent adds', () => {
  test('is answered only once its upload landed, and is drawn from this device meanwhile', async () => {
    const { owing, platform } = await fresh()
    const hash = 'f6'.repeat(32)
    const lands: ((value: unknown) => void)[] = []
    let open = false
    state.put = () => (open ? Promise.resolve({ hash, stored: true }) : new Promise((resolve) => lands.push(resolve)))
    let answered: boolean | null = null
    const going = owing
      .owe(owed(hash))
      .then((held) => held?.landed)
      .then((landed) => (answered = landed ?? null))
    await vi.waitFor(() => expect(putsOf(hash)).toBe(1))
    expect(platform.imageUrl(`https://orden.so/i/${hash}.png`)).toMatch(/^blob:/)
    expect(answered).toBeNull()
    open = true
    for (const land of lands) land({ hash, stored: true })
    await going
    expect(answered).toBe(true)
    expect(putsOf(hash)).toBe(1)
  })
  test('is answered as not landed when the upload fails, and is still owed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { owing } = await started()
    const hash = '07'.repeat(32)
    state.put = () => Promise.reject(new Error('Failed to fetch'))
    expect(await (await owing.owe(owed(hash)))?.landed).toBe(false)
    state.put = () => Promise.resolve({ hash, stored: true })
    await vi.advanceTimersByTimeAsync(3_000)
    expect(putsOf(hash)).toBe(2)
  })
})
