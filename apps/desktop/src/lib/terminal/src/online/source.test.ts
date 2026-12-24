import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type ClientFrame, IMAGE_PART, type ServerFrame } from '@orden/online/wire'
import { Disk } from '../../../../../test/disk'
import { ApiError } from '../../../accounts/src/client'
import type { Said } from '../source'
import { termText } from '@orden/online/term'
import { termSession } from './calls'
import { OnlineSource } from './source'

type Heard = ServerFrame | { t: 'dropped' }
interface Linked {
  heard: (frame: Heard) => void
}
const seen = vi.hoisted(
  (): {
    version: number
    passes: number
    forgets: (() => void)[]
    closed: number
    links: Linked[]
    said: ClientFrame[]
    up: boolean
  } => ({
    version: 2,
    passes: 0,
    forgets: [],
    closed: 0,
    links: [],
    said: [],
    up: true,
  }),
)
vi.mock('../../../accounts/src/account.svelte', () => ({
  account: {
    me: 'token',
    forgetWithSession: (clear: () => void) => void seen.forgets.push(clear),
    holdsNoAccount: () => undefined,
  },
}))
vi.mock('../../../sync-store/src/api', () => ({
  sync: {
    get first() {
      return seen.version === 1 ? {} : null
    },
  },
}))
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
  invoke: (command: string, args: Record<string, unknown>) => disk.invoke(command, args),
}))
vi.mock('./calls', async (real) => ({
  ...(await real<typeof import('./calls')>()),
  termSession: vi.fn(),
}))
vi.mock('../../../online-link/src/api', async (real) => ({
  ...(await real<typeof import('../../../online-link/src/api')>()),
  Link: class {
    constructor(_name: string, _world: unknown, heard: (frame: Heard) => void) {
      seen.links.push({ heard })
    }
    open(): void {
      // The socket stays shut here.
    }
    close(): void {
      seen.closed += 1
    }
    say(frame: ClientFrame): boolean {
      seen.said.push(frame)
      return seen.up
    }
  },
}))
const disk = new Disk()
const FILE = '/space/Terminal.term'
const source = (path: () => string = () => FILE) =>
  new OnlineSource(
    path,
    () => '',
    () => Promise.resolve('device'),
    { tab: () => 't1', front: () => true, offer: () => undefined },
    { pages: false, native: false },
  )
const UNSAVED = '{"v":1,"machine":"m1","session":"s_unsaved"}\n'
async function linked(said: (what: Said) => void = () => undefined) {
  const online = new OnlineSource(
    () => null,
    () => UNSAVED,
    () => Promise.resolve('device'),
    { tab: () => 't1', front: () => true, offer: () => undefined },
    { pages: false, native: false },
  )
  const before = seen.links.length
  await online.start(80, 24, said)
  const link = seen.links[before]
  if (!link) throw new Error('the source opened no link')
  seen.said = []
  seen.up = true
  return { online, link }
}
async function hearing(frame: ServerFrame): Promise<Said[]> {
  const said: Said[] = []
  const { link } = await linked((what) => said.push(what))
  link.heard(frame)
  return said
}
describe('an online source told it is refused', () => {
  test('a session that is gone is said as gone, which only a new terminal answers', async () => {
    expect(await hearing({ t: 'refused', error: 'gone' })).toEqual([{ refused: 'This terminal is gone', gone: true }])
  })
  test('any other refusal is its words alone', async () => {
    expect(await hearing({ t: 'refused', error: 'allowance' })).toEqual([
      { refused: 'This month’s online hours are used' },
    ])
    expect(await hearing({ t: 'refused', error: 'role' })).toEqual([{ typing: false }])
  })
})
describe('an online source naming its session in its file', () => {
  const asked = vi.mocked(termSession)
  const term = (session: string, icon?: string) => termText({ v: 1, machine: 'm1', session, ...(icon ? { icon } : {}) })
  const begin = (one = source()) => one.start(80, 24, () => undefined)
  beforeEach(() => {
    asked.mockReset()
    asked.mockResolvedValue({ v: 1, machine: 'm1', session: 's_new' })
    disk.reset()
    seen.version = 2
  })
  test('asks by the file’s id with the session its words name, and writes the one the account answered', async () => {
    disk.files.set(FILE, term('s_old'))
    await begin()
    expect(asked).toHaveBeenCalledWith('file-1', 's_old')
    expect(disk.files.get(FILE)).toBe(term('s_new'))
  })
  test.each([1, 2])('under v%i keeps what the file came to hold while the account was asked', async (version) => {
    seen.version = version
    disk.files.set(FILE, '')
    const held = version === 1 ? term('s_theirs', 'leaf') : term('s_new', 'leaf')
    asked.mockImplementation(() => {
      disk.files.set(FILE, version === 1 ? held : term('s_old', 'leaf'))
      return Promise.resolve({ v: 1, machine: 'm1', session: 's_new' })
    })
    await begin()
    expect(disk.files.get(FILE)).toBe(held)
  })
  test('writes into the file under the name it was given meanwhile, and never brings the old one back', async () => {
    let at = FILE
    disk.files.set(FILE, '')
    asked.mockImplementation(() => {
      disk.files.delete(at)
      at = '/space/Build.term'
      disk.files.set(at, '')
      return Promise.resolve({ v: 1, machine: 'm1', session: 's_new' })
    })
    await begin(source(() => at))
    expect([...disk.files]).toEqual([['/space/Build.term', term('s_new')]])
  })
  test('writes nothing into a file it could not read', async () => {
    disk.files.set(FILE, 'sealed')
    disk.unreadable.add(FILE)
    await begin()
    expect(disk.files.get(FILE)).toBe('sealed')
  })
})
describe('an online source whose file the account does not have yet', () => {
  const asked = vi.mocked(termSession)
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    asked.mockReset()
    disk.files.set(FILE, '')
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
    await vi.advanceTimersByTimeAsync(500)
    expect(asked).toHaveBeenCalledTimes(3)
    await started
    expect(seen.passes).toBe(2)
  })
})
describe('an online source carrying a picture up', () => {
  const pictures = () => seen.said.filter((frame): frame is Extract<ClientFrame, { t: 'image' }> => frame.t === 'image')
  test('sends it in parts no larger than a frame, the last marked, and answers where it landed', async () => {
    const { online, link } = await linked()
    const landed = online.image(new Uint8Array(IMAGE_PART + 3).fill(7), 'png')
    await vi.waitFor(() => {
      expect(pictures()).toHaveLength(2)
    })
    expect(seen.said).toHaveLength(2)
    const [first, second] = pictures()
    expect(first?.last).toBe(false)
    expect(atob(first?.part ?? '')).toHaveLength(IMAGE_PART)
    expect(second).toEqual({ t: 'image', id: first?.id, kind: 'png', part: 'BwcH', last: true })
    link.heard({ t: 'image', id: first?.id ?? '', path: '/home/nib/a.png' })
    await expect(landed).resolves.toBe('/home/nib/a.png')
  })
  test('rejects where the machine could not write it, or the socket is not open', async () => {
    const { online, link } = await linked()
    const refused = online.image(new Uint8Array(1), 'png')
    await vi.waitFor(() => {
      expect(pictures()).toHaveLength(1)
    })
    link.heard({ t: 'image', id: pictures()[0]?.id ?? '', path: null })
    await expect(refused).rejects.toThrow('the machine did not take the picture')
    seen.up = false
    await expect(online.image(new Uint8Array(1), 'png')).rejects.toThrow('not connected')
  })
  test.each<Heard>([{ t: 'dropped' }, { t: 'refused', error: 'gone' }])(
    'is refused at once when the line ends before the machine answered: $t',
    async (end) => {
      const { online, link } = await linked()
      const lost = online.image(new Uint8Array(1), 'png')
      await vi.waitFor(() => expect(pictures()).toHaveLength(1))
      link.heard(end)
      await expect(lost).rejects.toThrow('the machine did not take the picture')
    },
  )
})
describe('an online source when the account is forgotten (#2167)', () => {
  test('lets go of the terminal it opened for the old account and says it is signed out', async () => {
    vi.mocked(termSession).mockResolvedValue({ v: 1, machine: 'm1', session: 's_old' })
    disk.files.set(FILE, '{"v":1,"machine":"m1","session":"s_old"}\n')
    const said: Said[] = []
    const open = source()
    await open.start(80, 24, (what) => said.push(what))
    const late: Said[] = []
    const ended = source()
    await ended.start(80, 24, (what) => late.push(what))
    ended.leave()
    const closed = seen.closed
    for (const forget of seen.forgets) forget()
    expect(seen.closed).toBeGreaterThan(closed)
    expect(said.at(-1)).toEqual({ refused: 'Sign in to use an online terminal' })
    expect(late).toEqual([])
  })
})
