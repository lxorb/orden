import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type ClientFrame, IMAGE_PART, type ServerFrame } from '@orden/online/wire'
import { withLook } from '../../../../../test/look'
import { ApiError } from '../../../accounts/src/client'
import type { Said } from '../source'
import { termSession } from './calls'
import { OnlineSource } from './source'

const seen = vi.hoisted(
  (): { words: string | null; written: string[]; passes: number; forgets: (() => void)[]; closed: number } => ({
    words: '',
    written: [],
    passes: 0,
    forgets: [],
    closed: 0,
  }),
)
vi.mock('../../../accounts/src/account.svelte', () => ({
  account: {
    accountToken: 'token',
    forgetWithSession: (clear: () => void) => void seen.forgets.push(clear),
    holdsNoAccount: () => undefined,
  },
}))
vi.mock('../../../sync-store/src/api', () => ({ sync: { version: 2 } }))
vi.mock('../../../sync-client/src/runner.svelte', () => ({
  runner: {
    idAt: () => Promise.resolve({ id: 'file-1', own: true }),
    kick: () => undefined,
    passNow: () => {
      seen.passes += 1
      return Promise.resolve(true)
    },
    wrote: () => Promise.resolve(),
  },
}))
vi.mock('../../../platform/src/tauri', async (real) => ({
  ...(await real<typeof import('../../../platform/src/tauri')>()),
  invoke: withLook(() => Promise.resolve(seen.words)),
}))
vi.mock('../../../file-writes/src/api', async (original) => ({
  ...(await original<typeof import('../../../file-writes/src/api')>()),
  writeFile: (_path: string, text: string) => {
    seen.written.push(text)
    return Promise.resolve()
  },
}))
vi.mock('./calls', async (real) => ({
  ...(await real<typeof import('./calls')>()),
  termSession: vi.fn(),
}))
vi.mock('../../../online-link/src/api', async (real) => ({
  ...(await real<typeof import('../../../online-link/src/api')>()),
  Link: class {
    open(): void {
      // The socket stays shut here.
    }
    close(): void {
      seen.closed += 1
    }
  },
}))
const source = () =>
  new OnlineSource(
    () => '/space/Terminal.term',
    () => '',
    () => Promise.resolve('device'),
    { tab: () => 't1', front: () => true, offer: () => undefined },
    { pages: false, native: false },
  )
function hearing(frame: ServerFrame): Said[] {
  const said: Said[] = []
  ;(source() as unknown as { heard(frame: ServerFrame, said: (what: Said) => void): void }).heard(frame, (what) =>
    said.push(what),
  )
  return said
}
describe('an online source told it is refused', () => {
  test('a session that is gone is said as gone, which only a new terminal answers', () => {
    expect(hearing({ t: 'refused', error: 'gone' })).toEqual([{ refused: 'This terminal is gone', gone: true }])
  })
  test('any other refusal is its words alone', () => {
    expect(hearing({ t: 'refused', error: 'allowance' })).toEqual([{ refused: 'This month’s online hours are used' }])
    expect(hearing({ t: 'refused', error: 'role' })).toEqual([{ typing: false }])
  })
})
describe('an online source starting under v2', () => {
  const asked = vi.mocked(termSession)
  const OLD = '{"v":1,"machine":"m1","session":"s_old"}\n'
  beforeEach(() => {
    asked.mockReset()
    seen.written = []
  })
  test('asks by the file’s id with the session its words name, and leaves them', async () => {
    seen.words = OLD
    asked.mockResolvedValue({ v: 1, machine: 'm1', session: 's_old' })
    await source().start(80, 24, () => undefined)
    expect(asked).toHaveBeenCalledWith('file-1', 's_old')
    expect(seen.written).toEqual([])
  })
  test('writes the session the account answered where the words name another, or none', async () => {
    seen.words = OLD
    asked.mockResolvedValue({ v: 1, machine: 'm1', session: 's_new' })
    await source().start(80, 24, () => undefined)
    seen.words = ''
    await source().start(80, 24, () => undefined)
    expect(asked).toHaveBeenLastCalledWith('file-1', undefined)
    expect(seen.written).toEqual([
      '{"v":1,"machine":"m1","session":"s_new"}\n',
      '{"v":1,"machine":"m1","session":"s_new"}\n',
    ])
  })
  test('writes nothing into a file it could not read', async () => {
    seen.words = null
    asked.mockResolvedValue({ v: 1, machine: 'm1', session: 's_new' })
    await source().start(80, 24, () => undefined)
    expect(seen.written).toEqual([])
  })
})
describe('an online source whose file the account does not have yet', () => {
  const asked = vi.mocked(termSession)
  beforeEach(() => {
    vi.useFakeTimers()
    asked.mockReset()
    seen.words = ''
    seen.passes = 0
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  test('has sync send it now, and asks again as soon as that pass is done', async () => {
    asked
      .mockRejectedValueOnce(new ApiError(404, 'not found'))
      .mockRejectedValueOnce(new ApiError(404, 'not found'))
      .mockResolvedValue({ v: 1, machine: 'm1', session: 's_new' })
    const started = source().start(80, 24, () => undefined)
    await vi.advanceTimersByTimeAsync(0)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(seen.passes).toBe(1)
    await vi.advanceTimersByTimeAsync(250)
    expect(asked).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(250)
    expect(asked).toHaveBeenCalledTimes(3)
    await started
    expect(seen.passes).toBe(2)
  })
})
describe('an online source carrying a picture up', () => {
  interface Inside {
    link: { say(frame: ClientFrame): boolean } | null
    heard(frame: ServerFrame, said: (what: Said) => void): void
  }
  test('sends it in parts no larger than a frame, the last marked, and answers where it landed', async () => {
    const online = source()
    const inside = online as unknown as Inside
    const frames: ClientFrame[] = []
    inside.link = {
      say: (frame) => {
        frames.push(frame)
        return true
      },
    }
    const landed = online.image(new Uint8Array(IMAGE_PART + 3).fill(7), 'png')
    await vi.waitFor(() => {
      expect(frames).toHaveLength(2)
    })
    const [first, second] = frames as Extract<ClientFrame, { t: 'image' }>[]
    expect(first?.last).toBe(false)
    expect(atob(first?.part ?? '')).toHaveLength(IMAGE_PART)
    expect(second).toEqual({ t: 'image', id: first?.id, kind: 'png', part: 'BwcH', last: true })
    inside.heard({ t: 'image', id: first?.id ?? '', path: '/home/nib/a.png' }, () => undefined)
    await expect(landed).resolves.toBe('/home/nib/a.png')
  })
  test('rejects where the machine could not write it, or the socket is not open', async () => {
    const online = source()
    const inside = online as unknown as Inside
    let id = ''
    inside.link = {
      say: (frame) => {
        if (frame.t === 'image') id = frame.id
        return true
      },
    }
    const refused = online.image(new Uint8Array(1), 'png')
    await vi.waitFor(() => {
      expect(id).not.toBe('')
    })
    inside.heard({ t: 'image', id, path: null }, () => undefined)
    await expect(refused).rejects.toThrow()
    inside.link = { say: () => false }
    await expect(online.image(new Uint8Array(1), 'png')).rejects.toThrow()
  })
})
describe('an online source when the account is forgotten (#2167)', () => {
  test('lets go of the terminal it opened for the old account and says it is signed out', async () => {
    vi.mocked(termSession).mockResolvedValue({ v: 1, machine: 'm1', session: 's_old' })
    seen.words = '{"v":1,"machine":"m1","session":"s_old"}\n'
    const said: Said[] = []
    const open = source()
    await open.start(80, 24, (what) => said.push(what))
    const late: Said[] = []
    const ended = source()
    await ended.start(80, 24, (what) => late.push(what))
    ended.end()
    const closed = seen.closed
    for (const forget of seen.forgets) forget()
    expect(seen.closed).toBeGreaterThan(closed)
    expect(said.at(-1)).toEqual({ refused: 'Sign in to use an online terminal' })
    expect(late).toEqual([])
  })
})
