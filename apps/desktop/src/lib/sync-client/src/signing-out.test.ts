import type { SyncSignIn } from '@orden/contracts'
import '../../sync-ports'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../../../test/signed-in'
import { memoryStorage } from '../../../../test/disk'

const forgotten = vi.hoisted(() => [] as string[])
vi.mock('./store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./store')>()),
  forgetSyncStore: (id: string) => {
    forgotten.push(id)
    return Promise.resolve()
  },
}))
const devices = vi.hoisted(() => ({
  asked: 0,
  answer: (): Promise<unknown> => Promise.resolve({ devices: [] }),
}))
vi.mock('../../accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/client')>()),
  request: () => {
    devices.asked += 1
    return devices.answer()
  },
}))
vi.stubGlobal('localStorage', memoryStorage())
const { runner } = await import('./runner.svelte')
const { DeviceNames } = await import('./device-names')
const { workspace } = await import('../../workspace/src/api')
beforeEach(() => {
  forgotten.length = 0
  workspace.changeSpaces(() => [])
})
function engineWithOneSpace() {
  let open = true
  const store = {
    read: async (gets: readonly unknown[]) => {
      await new Promise((settle) => setTimeout(settle, 5))
      if (!open) throw new Error('the sync store is not open')
      return gets.map(() => ({ key: 'first', value: 1 }))
    },
    close: () => {
      open = false
      return Promise.resolve()
    },
  }
  const space = { id: 's1', row: { root: '/Notes', role: 'owner' }, entries: new Map() }
  return {
    core: {
      spaces: new Map([['s1', space]]),
      firsts: new Set(['s1']),
      store,
      isHeld: () => false,
      world: {},
      use: (run: () => Promise<unknown>) => run(),
    },
    quit: () => Promise.resolve(),
    stop: () => undefined,
  }
}
describe('signing out', () => {
  test('writes the mirrors before the store is closed, though syncing stops at once', async () => {
    runner.runs(engineWithOneSpace() as never)
    const leaving = runner.signedOut('u1')
    const stopping = runner.stop()
    await Promise.all([leaving, stopping])
    const kept = JSON.parse(localStorage.getItem('orden:mirrors') ?? 'null') as {
      account: string
      mirrors: Record<string, { spaceId: string }>
    } | null
    expect(kept?.account).toBe('u1')
    expect(kept?.mirrors['/Notes']?.spaceId).toBe('s1')
    expect(forgotten).toEqual(['u1'])
  })
})
function engineWithSpaces(waiting: ReadonlySet<string>, unsentFiles: ReadonlySet<string> = new Set()) {
  const store = {
    read: (gets: readonly unknown[]) => Promise.resolve(gets.map(() => ({ key: 'first' }))),
    close: () => Promise.resolve(),
  }
  const spaces = new Map(
    ['Notes', 'Draft'].map((name) => [
      name,
      {
        id: name,
        row: { root: `/${name}`, role: 'owner' },
        entries: new Map(),
        outbox: unsentFiles.has(name) ? [{}] : [],
        disk: { list: () => Promise.resolve([]) },
      },
    ]),
  )
  return {
    core: { spaces, firsts: new Set(spaces.keys()), store, isHeld: () => false, touched: new Set<string>(), world: {} },
    waiting: (id: string) => waiting.has(id),
    quit: () => Promise.resolve(),
    stop: () => undefined,
  }
}
describe('a browser signed out of', () => {
  test.each([
    ['change', engineWithSpaces(new Set(['Draft']))],
    ['file the account has not taken', engineWithSpaces(new Set(), new Set(['Draft']))],
  ])('drops the spaces all of which reached the account and keeps one with an unsent %s', async (_said, engine) => {
    const { leftBy, leftByAnother, leftGone } = await import('../../left-spaces/src/api')
    workspace.changeSpaces(() => [
      { id: '1', name: 'Notes', root: '/Notes' },
      { id: '2', name: 'Draft', root: '/Draft' },
    ])
    const dropped: string[] = []
    const drop = vi.spyOn(workspace, 'dropSpace').mockImplementation((root) => {
      dropped.push(root)
      leftGone(root)
      return Promise.resolve()
    })
    runner.runs(engine as never)
    await runner.signedOut('u2')
    expect(dropped).toEqual(['/Notes'])
    expect(leftBy('/Notes')).toBe(null)
    expect(leftBy('/Draft')).toBe('u2')
    expect(leftByAnother('/Draft', 'someone else')).toBe(true)
    drop.mockRestore()
  })
  test('keeps every space, as nobody’s, when the account itself was deleted', async () => {
    const { leaveSpaces, leftBy } = await import('../../left-spaces/src/api')
    workspace.changeSpaces(() => [{ id: '1', name: 'Notes', root: '/Notes' }])
    leaveSpaces('u3', ['/Notes'])
    const drop = vi.spyOn(workspace, 'dropSpace')
    runner.runs(engineWithSpaces(new Set()) as never)
    await runner.signedOut('u3', true)
    expect(drop).not.toHaveBeenCalled()
    expect(leftBy('/Notes')).toBe(null)
    drop.mockRestore()
  })
})
describe("a device's name", () => {
  test('is asked for once by everyone who wants it at once, and a failure is not kept', async () => {
    const names = new DeviceNames(
      () => 'u1',
      () => signedIn('t1'),
    )
    devices.asked = 0
    let answer: (value: unknown) => void = () => undefined
    devices.answer = () => new Promise((settle) => (answer = settle))
    const first = names.of('u1', 'd1')
    const second = names.of('u1', 'd1')
    await vi.waitFor(() => expect(devices.asked).toBe(1))
    answer({ devices: [{ id: 'd1', name: 'Laptop' }] })
    expect(await Promise.all([first, second])).toEqual(['Laptop', 'Laptop'])
    expect(devices.asked).toBe(1)
    const later = new DeviceNames(
      () => 'u1',
      () => signedIn('t1'),
    )
    devices.answer = () => Promise.reject(new Error('offline'))
    expect(await later.of('u1', 'd1')).toBe('')
    devices.answer = () => Promise.resolve({ devices: [{ id: 'd1', name: 'Laptop' }] })
    expect(await later.of('u1', 'd1')).toBe('Laptop')
  })
  test('is asked only for the account signed in, again once another is, and never with no sign-in', async () => {
    const who = { id: 'u1', signIn: signedIn('t1') as SyncSignIn | null }
    const names = new DeviceNames(
      () => who.id,
      () => who.signIn,
    )
    devices.asked = 0
    devices.answer = () => Promise.resolve({ devices: [{ id: 'd1', name: 'Laptop' }] })
    expect(await names.of('u1', 'd1')).toBe('Laptop')
    Object.assign(who, { id: 'u2', signIn: signedIn('t2') })
    expect(await names.of('u1', 'd1')).toBe('')
    expect(devices.asked).toBe(1)
    who.signIn = null
    expect(await names.of('u2', 'd1')).toBe('')
    expect(devices.asked).toBe(1)
    who.signIn = signedIn('t2')
    devices.answer = () => Promise.resolve({ devices: [{ id: 'd1', name: 'Phone' }] })
    expect(await names.of('u2', 'd1')).toBe('Phone')
  })
})
