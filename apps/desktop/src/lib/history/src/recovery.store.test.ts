import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import type { Tab } from '../../documents/src/api'
import type { Me } from '../../accounts/test/fakes'

const page = new EventTarget()
vi.stubGlobal('window', page)
vi.stubGlobal('localStorage', memoryStorage())
const sent = vi.hoisted(() => ({
  calls: [] as { command: string; args: Record<string, unknown> }[],
  full: false,
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    sent.calls.push({ command, args })
    return Promise.resolve(0)
  },
  keepVersion: (path: string, content: string) => {
    sent.calls.push({ command: 'snapshot_note', args: { path, content } })
    return Promise.resolve(!sent.full)
  },
  isDesktop: true,
  isNative: true,
}))
const open = vi.hoisted(() => ({
  notes: [] as { key: string; path: string; text: string; revision: number }[],
  putBack: [] as string[],
  refuses: false,
  told: [] as string[],
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    get worthKeeping() {
      return open.notes
    },
    restoreVersion: (text: string) => Promise.resolve(!open.refuses && open.putBack.push(text) > 0),
  },
  notices: () => Promise.resolve({ failed: { tell: (words: string) => open.told.push(words) } }),
}))
const server = vi.hoisted(() => {
  const settings: Record<string, Record<string, unknown>> = {}
  return { settings, offline: false, unreached: 0 }
})
vi.mock('../../accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/client')>()),
  api: {
    saveSettings: (me: Me, patch: Record<string, unknown>) =>
      me.ask(async (token) => {
        if (server.offline) {
          server.unreached++
          throw new Error('offline')
        }
        server.settings[token] = { ...server.settings[token], ...patch }
        return { settings: server.settings[token] }
      }),
    signOut: async () => undefined,
  },
}))
const { recovery } = await import('./recovery.svelte')
const { DEFAULT_DAYS, DEFAULT_MINUTES } = await import('../../snapshots/src/api')
const MINUTE = 60 * 1000
beforeEach(() => {
  vi.useFakeTimers()
  sent.calls = []
  open.notes = []
  recovery.setEvery(DEFAULT_MINUTES)
  recovery.setDays(DEFAULT_DAYS)
  localStorage.clear()
  sent.calls = []
})
afterEach(() => {
  vi.useRealTimers()
})
const commands = () => sent.calls.map((one) => one.command)
describe('the versions kept while a note is being written in', () => {
  test('sweeps once on the way up, by the retention that is set', () => {
    const stop = recovery.start()
    expect(sent.calls[0]).toEqual({ command: 'purge_snapshots', args: { days: DEFAULT_DAYS } })
    stop()
  })
  test('keeps every note that has been typed in, on one timer', async () => {
    open.notes = [
      { key: 'a', path: '/notes/a.md', text: 'one', revision: 1 },
      { key: 'b', path: '/notes/b.md', text: 'two', revision: 1 },
    ]
    const stop = recovery.start()
    sent.calls = []
    await vi.advanceTimersByTimeAsync(DEFAULT_MINUTES * MINUTE)
    expect(commands()).toEqual(['snapshot_note', 'snapshot_note'])
    expect(sent.calls.map((one) => one.args.path)).toEqual(['/notes/a.md', '/notes/b.md'])
    stop()
  })
  test.each([
    ['no note is open', []],
    ['nobody typed in the one that is', [{ key: 'a', path: '/notes/a.md', text: 'one', revision: 0 }]],
    ['it has nothing in it', [{ key: 'a', path: '/notes/a.md', text: '   \n', revision: 1 }]],
  ])('and nothing at all where %s', (_, notes) => {
    open.notes = notes
    const stop = recovery.start()
    sent.calls = []
    vi.advanceTimersByTime(DEFAULT_MINUTES * MINUTE)
    expect(commands()).toEqual([])
    stop()
  })
  test('keeps a version it could not keep at the next round, though nothing was typed since', async () => {
    open.notes = [{ key: 'a', path: '/notes/a.md', text: 'one', revision: 1 }]
    const stop = recovery.start()
    sent.calls = []
    sent.full = true
    await vi.advanceTimersByTimeAsync(DEFAULT_MINUTES * MINUTE)
    sent.full = false
    await vi.advanceTimersByTimeAsync(2 * DEFAULT_MINUTES * MINUTE)
    expect(commands()).toEqual(['snapshot_note', 'snapshot_note'])
    stop()
  })
  test('an older version is put over the words only once those are kept', async () => {
    const tab = { path: '/notes/a.md', note: { text: 'typed since' } } as unknown as Tab
    sent.full = true
    const put = () => recovery.putBack('older', tab, () => undefined)
    expect(await put()).toBe(false)
    expect([open.putBack, open.told]).toEqual([[], ['Not done']])
    sent.full = false
    open.refuses = true
    expect(await put()).toBe(false)
    expect([open.putBack, open.told]).toEqual([[], ['Not done']])
    open.refuses = false
    expect(await put()).toBe(true)
    expect(open.putBack).toEqual(['older'])
    expect(sent.calls.at(-1)?.args).toEqual({ path: '/notes/a.md', content: 'typed since' })
  })
  test('keeps a version again once the words have moved, and not before', async () => {
    open.notes = [{ key: 'a', path: '/notes/a.md', text: 'one', revision: 1 }]
    const stop = recovery.start()
    sent.calls = []
    await vi.advanceTimersByTimeAsync(DEFAULT_MINUTES * MINUTE)
    expect(commands()).toEqual(['snapshot_note'])
    sent.calls = []
    await vi.advanceTimersByTimeAsync(DEFAULT_MINUTES * MINUTE)
    expect(commands()).toEqual([])
    open.notes = [{ key: 'a', path: '/notes/a.md', text: 'one, typed', revision: 2 }]
    await vi.advanceTimersByTimeAsync(DEFAULT_MINUTES * MINUTE)
    expect(sent.calls).toEqual([{ command: 'snapshot_note', args: { path: '/notes/a.md', content: 'one, typed' } }])
    stop()
  })
  test('follows the interval that is chosen', () => {
    open.notes = [{ key: 'a', path: '/notes/a.md', text: 'one', revision: 1 }]
    const stop = recovery.start()
    recovery.setEvery(1)
    sent.calls = []
    vi.advanceTimersByTime(MINUTE)
    expect(commands()).toEqual(['snapshot_note'])
    stop()
  })
  test('and stops altogether when it is off', () => {
    open.notes = [{ key: 'a', path: '/notes/a.md', text: 'one', revision: 1 }]
    const stop = recovery.start()
    recovery.setEvery(0)
    sent.calls = []
    vi.advanceTimersByTime(60 * MINUTE)
    expect(commands()).toEqual([])
    stop()
  })
  test('nothing is left running once it is stopped', () => {
    open.notes = [{ key: 'a', path: '/notes/a.md', text: 'one', revision: 1 }]
    recovery.start()()
    sent.calls = []
    vi.advanceTimersByTime(48 * 60 * MINUTE)
    expect(commands()).toEqual([])
  })
  test('a retention chosen sweeps at once', () => {
    recovery.setDays(1)
    expect(sent.calls).toEqual([{ command: 'purge_snapshots', args: { days: 1 } }])
  })
  test('the choices are remembered', () => {
    recovery.setEvery(15)
    recovery.setDays(30)
    expect(localStorage.getItem('orden:recovery')).toBe(JSON.stringify({ every: 15, days: 30 }))
  })
  test('and taken from the account', () => {
    recovery.receive({ recoveryEvery: 1, recoveryDays: 30 })
    expect(recovery.every).toBe(1)
    expect(recovery.days).toBe(30)
  })
  test('but not a number the app has no option for', () => {
    recovery.receive({ recoveryEvery: 3, recoveryDays: 365 })
    expect(recovery.every).toBe(DEFAULT_MINUTES)
    expect(recovery.days).toBe(DEFAULT_DAYS)
  })
})
describe('another window', () => {
  test('choosing how long versions are kept is what this window sweeps by', () => {
    const stop = recovery.start()
    sent.calls = []
    localStorage.setItem('orden:recovery', JSON.stringify({ every: 0, days: 30 }))
    page.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:recovery' }))
    stop()
    expect(recovery.days).toBe(30)
    expect(recovery.every).toBe(0)
    expect(sent.calls).toContainEqual({ command: 'purge_snapshots', args: { days: 30 } })
  })
  test('keeps what it chose when this one chooses the other half', () => {
    localStorage.setItem('orden:recovery', JSON.stringify({ every: DEFAULT_MINUTES, days: 30 }))
    recovery.setEvery(1)
    expect(JSON.parse(localStorage.getItem('orden:recovery') ?? '')).toEqual({ every: 1, days: 30 })
  })
})
describe('another account in the same window (#2344)', () => {
  test('starts from its own choices or the defaults and none of the last account’s, and the same account again keeps its own', async () => {
    const { account } = await import('../../accounts/src/account.svelte')
    const signedIn = async (who: string) => {
      await account.signOut()
      account.token = who
      account.user = { id: who, email: `${who}@example.org`, name: who }
    }
    server.settings = {}
    await signedIn('alice')
    recovery.receive({ recoveryEvery: 1, recoveryDays: 30 })
    expect(recovery.days).toBe(30)
    await signedIn('bob')
    recovery.receive({})
    expect(recovery.every).toBe(DEFAULT_MINUTES)
    expect(recovery.days).toBe(DEFAULT_DAYS)
    expect(localStorage.getItem('orden:recovery')).toBe(JSON.stringify({ every: DEFAULT_MINUTES, days: DEFAULT_DAYS }))
    recovery.setDays(1)
    await vi.waitFor(() => expect(server.settings.bob).toEqual({ recoveryDays: 1 }))
    await signedIn('bob')
    recovery.receive({})
    expect(recovery.days).toBe(1)
    await signedIn('alice')
    recovery.receive({ recoveryEvery: 1, recoveryDays: 30 })
    expect(recovery.every).toBe(1)
    expect(recovery.days).toBe(30)
    await signedIn('bob')
    recovery.receive({ recoveryDays: 1 })
    expect(recovery.every).toBe(DEFAULT_MINUTES)
    account.token = null
    account.user = null
  })
  test('what an account still owes from this device comes back with it and reaches it as it was, not as the next account left it', async () => {
    const { account } = await import('../../accounts/src/account.svelte')
    const signedIn = async (who: string) => {
      await account.signOut()
      account.token = who
      account.user = { id: who, email: `${who}@example.org`, name: who }
    }
    server.settings = {}
    await signedIn('alice')
    recovery.receive({})
    server.offline = true
    recovery.setDays(30)
    await vi.waitFor(() => expect(server.unreached).toBe(1))
    server.offline = false
    await signedIn('bob')
    recovery.receive({})
    expect(recovery.days).toBe(DEFAULT_DAYS)
    recovery.setDays(1)
    await signedIn('alice')
    recovery.receive({})
    expect(recovery.days).toBe(30)
    await vi.waitFor(() => expect(server.settings.alice).toEqual({ recoveryDays: 30 }))
    expect(recovery.days).toBe(30)
    account.token = null
    account.user = null
  })
})
