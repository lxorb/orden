import '../../sync-ports'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Said } from '../../platform/src/windows'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { memoryStorage } from '../test/memory-storage'
import { freshDevice } from '../test/sim-device'

vi.mock('../../platform/src/windows', async (original) => {
  const real = await original<typeof import('../../platform/src/windows')>()
  const ends: { onmessage: ((event: MessageEvent<unknown>) => void) | null }[] = []
  const end = () => {
    const line = {
      onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
      postMessage: (message: unknown) => {
        for (const one of ends) {
          if (one !== line) one.onmessage?.({ data: message } as MessageEvent<unknown>)
        }
      },
    }
    ends.push(line)
    return line
  }
  const [mine, theirs] = [end(), end()]
  return { ...real, windows: new real.Windows(() => mine), other: new real.Windows(() => theirs) }
})
const opening = vi.hoisted(() => ({
  open: (_account: string): Promise<unknown> => Promise.reject(new Error('the store refused')),
  forgotten: [] as string[],
}))
vi.mock('./store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./store')>()),
  openSyncStore: (account: string) => opening.open(account),
  forgetSyncStore: (account: string) => {
    opening.forgotten.push(account)
    return Promise.resolve()
  },
}))
const worlds = vi.hoisted(() => ({ made: (): unknown => null }))
vi.mock('./app-world', () => ({ appWorld: () => worlds.made() }))
const leaving = vi.hoisted(() => ({ asked: 0 }))
vi.mock('./left', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./left')>()),
  leaveUnsent: () => {
    leaving.asked += 1
    return Promise.resolve(false)
  },
}))
vi.stubGlobal('localStorage', memoryStorage())
function locksOf() {
  const holders = new Map<string, boolean>()
  const waiting = new Map<string, (() => void)[]>()
  const release = (name: string) => {
    holders.delete(name)
    waiting.get(name)?.shift()?.()
  }
  const manager = {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as (lock: unknown) => Promise<unknown> | undefined
      const options = (rest.length > 1 ? rest[0] : {}) as {
        ifAvailable?: boolean
        signal?: AbortSignal
      }
      if (options.ifAvailable && holders.get(name)) return Promise.resolve(run(null))
      return new Promise((resolve, reject) => {
        const go = () => {
          holders.set(name, true)
          void Promise.resolve(run({ name })).then((value) => {
            release(name)
            resolve(value)
          })
        }
        if (!holders.get(name)) {
          go()
          return
        }
        const queue = waiting.get(name) ?? []
        waiting.set(name, queue)
        queue.push(go)
        options.signal?.addEventListener('abort', () => {
          queue.splice(queue.indexOf(go), 1)
          reject(new DOMException('gave up', 'AbortError'))
        })
      })
    },
  } as unknown as LockManager
  return {
    manager,
    busy: (name: string) => holders.set(name, true),
    free: release,
  }
}
const { other, windows } = (await import('../../platform/src/windows')) as unknown as {
  other: import('../../platform/src/windows').Windows
  windows: import('../../platform/src/windows').Windows
}
const { MemoryDisk, MemoryStore, put, runner } = await import('./api')
const { account } = await import('../../accounts/src/account.svelte')
const { workspace } = await import('../../workspace/src/api')
const flush = async () => {
  for (let at = 0; at < 30; at += 1) await Promise.resolve()
}
const signedInAs = (id: string) => {
  account.user = { id } as never
}
const leading = async (id: string, store = new MemoryStore(`device-${id}`), world?: unknown) => {
  opening.open = () => Promise.resolve(store.open())
  const disk = new MemoryDisk()
  worlds.made = () =>
    world ?? {
      disk,
      account: { ask: () => Promise.resolve(null) },
      name: 'here',
      now: () => 1000,
      random: Math.random,
      digest: (text: string) => Promise.resolve(text),
      join: (root: string, path: string) => `${root}/${path}`,
      foldsCase: true,
      platform: 'other',
    }
  const page = { addEventListener: () => undefined, removeEventListener: () => undefined }
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', { ...page, hidden: false, visibilityState: 'visible' })
  signedInAs(id)
  await runner.start()
  const engine = runner.engine
  if (!engine) throw new Error('the window did not take the engine')
  return { engine, disk }
}
const following = async (id: string, answers: Record<string, unknown>) => {
  signedInAs(id)
  locks.busy(`orden-sync:${id}`)
  void runner.start()
  const asked: unknown[] = []
  stops.push(
    other.hear('sync-ask', (said) => {
      asked.push([said.what, said.args])
      other.say('sync-said', { account: id, id: said.id, to: windows.me, value: answers[said.what as string] })
    }),
  )
  await flush()
  return asked
}
let locks: ReturnType<typeof locksOf>
const stops: (() => void)[] = []
const heardByOther = (kind: string) => {
  const heard: Said[] = []
  stops.push(other.hear(kind, (said) => heard.push(said)))
  return heard
}
beforeEach(() => {
  locks = locksOf()
  vi.stubGlobal('navigator', { locks: locks.manager })
  opening.forgotten.length = 0
  opening.open = () => Promise.reject(new Error('the store refused'))
})
afterEach(async () => {
  for (const stop of stops.splice(0)) stop()
  await runner.stop()
  vi.unstubAllGlobals()
  vi.stubGlobal('localStorage', memoryStorage())
})
describe('a window with no engine and nobody who has one', () => {
  test('after an engine that would not start, a pass answers at once and nothing is owed', async () => {
    signedInAs('a')
    await runner.start().catch(() => undefined)
    let answer: boolean | undefined
    void runner.passNow().then((said) => (answer = said))
    await flush()
    expect(answer).toBe(false)
    const owed = heardByOther('sync-owed')
    await runner.wrote('/s/a.md', 'words')
    expect(owed).toEqual([])
  })
  test('while its own engine is starting, too', async () => {
    signedInAs('a')
    let refuse: () => void = () => undefined
    opening.open = () => new Promise((_, reject) => (refuse = () => reject(new Error('the store refused'))))
    const starting = runner.start().catch(() => undefined)
    await flush()
    let answer: boolean | undefined
    void runner.passNow().then((said) => (answer = said))
    await flush()
    expect(answer).toBe(false)
    refuse()
    await starting
  })
})
describe('what a window owes', () => {
  test('is bounded, and one note is owed once', async () => {
    signedInAs('a')
    locks.busy('orden-sync:a')
    void runner.start()
    await flush()
    const owedToALeader = async () => {
      const owed = heardByOther('sync-owed')
      other.say('sync-leader', { account: 'a' })
      await vi.waitFor(() => expect(owed.length).toBeGreaterThan(0))
      return owed.length
    }
    for (let at = 0; at < 5; at += 1) await runner.wrote('/s/one.md', `words ${String(at)}`)
    expect(await owedToALeader()).toBe(1)
    for (let at = 0; at < 5_000; at += 1) await runner.wrote(`/s/${String(at)}.md`, 'x')
    const owed = await owedToALeader()
    expect(owed).toBeGreaterThan(1)
    expect(owed).toBeLessThanOrEqual(1_000)
  })
  test('goes with the account: nothing of A is said once B is here', async () => {
    signedInAs('a')
    locks.busy('orden-sync:a')
    locks.busy('orden-sync:b')
    void runner.start()
    await flush()
    await runner.wrote('/s/secret.md', 'words of A')
    await runner.stop()
    signedInAs('b')
    void runner.start()
    await flush()
    const owed = heardByOther('sync-owed')
    other.say('sync-leader', { account: 'b' })
    await flush()
    expect(owed).toEqual([])
    other.say('sync-leader', { account: 'a' })
    await flush()
    expect(owed).toEqual([])
  })
})
describe('the engine’s window', () => {
  test('takes what its own account owes and nothing of another’s', async () => {
    const { engine } = await leading('b')
    const saved = vi.spyOn(engine, 'saved').mockResolvedValue()
    const took = heardByOther('sync-took')
    const item = (id: string, text: string) => ({ id, what: { kind: 'wrote', path: '/s/a.md', text } })
    other.say('sync-owed', { account: 'a', item: item('1', 'words of A') })
    other.say('sync-owed', { account: 'b', item: item('2', 'words of B') })
    await vi.waitFor(() => expect(took.map((one) => one.id)).toEqual(['2']))
    expect(saved.mock.calls).toEqual([['/s/a.md', 'words of B']])
  })
  test('answers another window asking what id sync gave a file', async () => {
    const { engine, disk } = await leading('a')
    await engine.core.commit(engine.core.addSpace('s1', '/s', 'owner'))
    await disk.typed('/s/Plan.md', '# Plan\n')
    const id = await engine.created('/s/Plan.md', false, '# Plan\n')
    expect(engine.entryAt('/s/Plan.md')?.id).toBe(id)
    const said = heardByOther('sync-said')
    other.say('sync-ask', { account: 'a', id: 'q1', what: 'id-at', args: { path: '/s/Plan.md' } })
    await vi.waitFor(() => expect(said).toHaveLength(1))
    expect(said[0]).toMatchObject({ id: 'q1', to: other.me, value: { id, own: true } })
  })
  test('on a follower, focus, coming back online and a visible window’s beat reach it (#2321)', async () => {
    const listeners = new Map<string, () => void>()
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: () => undefined,
    })
    vi.stubGlobal('document', {
      hidden: false,
      visibilityState: 'visible',
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: () => undefined,
    })
    vi.useFakeTimers()
    try {
      signedInAs('a')
      locks.busy('orden-sync:a')
      void runner.start()
      await flush()
      other.say('sync-leader', { account: 'a' })
      await flush()
      const kicks = heardByOther('sync-kick')
      listeners.get('focus')?.()
      expect(kicks).toHaveLength(1)
      listeners.get('online')?.()
      expect(kicks).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(kicks).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('signing out in a window with no engine', () => {
  test('tells nothing to delete under the engine: the store goes once its window let go', async () => {
    signedInAs('a')
    locks.busy('orden-sync:local')
    locks.busy('orden-sync:a')
    void runner.start()
    await flush()
    const leaving = runner.signedOut('a')
    await flush()
    expect(opening.forgotten).toEqual([])
    locks.free('orden-sync:a')
    locks.free('orden-sync:local')
    await leaving
    expect(opening.forgotten).toEqual(['a'])
  })
})
describe('signing out, asked, in a window with no engine', () => {
  const leader = (unsent: boolean) => {
    stops.push(
      other.hear('sync-ask', (said) => {
        const value = said.what === 'unsent' ? unsent : said.what === 'pass' ? true : null
        other.say('sync-said', { account: 'a', id: said.id, to: windows.me, value })
      }),
    )
  }
  for (const unsent of [true, false]) {
    test(`asks the engine's window, and asks the reader only when changes are unsent (${String(unsent)})`, async () => {
      leaving.asked = 0
      signedInAs('a')
      locks.busy('orden-sync:a')
      void runner.start()
      await flush()
      other.say('sync-leader', { account: 'a' })
      await flush()
      leader(unsent)
      const left = await runner.sentBeforeLeaving()
      expect(leaving.asked).toBe(unsent ? 1 : 0)
      expect(left).toBe(!unsent)
    })
  }
})
describe('the id sync gave a file, in a window that does not run sync', () => {
  test('is none while nobody runs it, and asked of the window that does', async () => {
    const answers: Record<string, unknown> = { 'id-at': { id: 'a1', own: true } }
    const asked = await following('a', answers)
    expect(await runner.idAt('/s/Notepad.application')).toEqual({ none: 'not-running' })
    other.say('sync-leader', { account: 'a' })
    expect(await runner.idAt('/s/Notepad.application')).toEqual({ id: 'a1', own: true })
    expect(asked).toEqual([['id-at', { path: '/s/Notepad.application' }]])
    answers['id-at'] = null
    expect(await runner.idAt('/s/Notepad.application')).toEqual({ none: 'not-running' })
  })
})
describe('whether a note at a path is the one sync brought back, in a window that does not run sync', () => {
  test('is asked of the window that does, both its id and its words', async () => {
    const answers: Record<string, unknown> = { 'id-at': { id: 'a1', own: true }, holds: true }
    const asked = await following('a', answers)
    other.say('sync-leader', { account: 'a' })
    expect(await runner.broughtBack('a1', '/s/A/kept.md')).toBe(true)
    expect(asked).toEqual([
      ['id-at', { path: '/s/A/kept.md' }],
      ['holds', { path: '/s/A/kept.md' }],
    ])
    answers.holds = false
    expect(await runner.broughtBack('a1', '/s/A/kept.md')).toBe(false)
    expect(await runner.broughtBack('another', '/s/A/kept.md')).toBe(false)
  })
})
describe('the engine’s window reconciling with the folder of a space away', () => {
  test('keeps the words written here and not sent, and they reach the account (lxorb/orden-issues#2225)', async () => {
    const reference = new ReferenceAccount(new Clock(), SEEDED)
    const network = { on: true }
    const here = await freshDevice(reference, 'here', {}, () => (network.on ? undefined : null))
    const before = here.engine
    const root = here.space().row.root
    await before.pass('sim')
    await before.core.commit([put('meta', { key: 'first:sim', value: 1 })])
    expect(await here.disk.read(`${root}/Plan.md`)).not.toBeNull()
    network.on = false
    const at = `${root}/Plan.md`
    await here.disk.typed(at, `${(await here.disk.read(at)) ?? ''}\nmk77z not sent\n`)
    await before.foreign(at)
    await before.pass('sim')
    const world = before.core.world
    await before.quit()
    before.stop()
    await before.core.store.close()
    Object.assign(world, { there: () => Promise.resolve(false) })
    for (const path of [...here.disk.files.keys()]) if (path.startsWith(`${root}/`)) await here.disk.remove(path)
    here.disk.folders.delete(root)
    const spaces = workspace.spaces
    Object.assign(workspace, { spaces: [] })
    Object.assign(account, { token: 'session' })
    const listing = vi.spyOn(account, 'loadSpaces').mockImplementation(() => {
      Object.assign(account, { spaces: [{ id: 'sim', name: 'here', role: 'owner' }] })
      return Promise.resolve()
    })
    const adopting = vi.spyOn(workspace, 'adoptSpace').mockResolvedValue(`${root} 2`)
    try {
      const { engine } = await leading('u1', here.store, world)
      await runner.passNow()
      expect(listing).toHaveBeenCalled()
      expect(engine.core.spaces.get('sim')?.row.root).toBe(root)
      network.on = true
      let sent = ''
      for (let round = 0; round < 8 && !sent.includes('mk77z'); round += 1) {
        await engine.pass('sim')
        sent = (await reference.view()).texts.n1 ?? ''
      }
      expect(sent).toContain('mk77z')
    } finally {
      listing.mockRestore()
      adopting.mockRestore()
      Object.assign(workspace, { spaces })
      Object.assign(account, { token: null, spaces: [] })
    }
  })
})
