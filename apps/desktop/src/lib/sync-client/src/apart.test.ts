import { describe, expect, test } from 'vitest'
import { frame, opsRequestOf, unframe } from '@orden/sync-core'
import { Clock, ReferenceAccount, type Route, SEEDED } from '@orden/sync-core/sim'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import type { MemoryDisk } from './memory-disk'
import { firstPass } from './migrate'

const full = (device: FreshDevice, path: string) => `${device.space().row.root}/${path}`
async function passes(...devices: FreshDevice[]) {
  for (let round = 0; round < 4; round += 1) for (const one of devices) await one.engine.pass('sim')
}
async function folder(device: FreshDevice, path: string) {
  await device.disk.mkdir(full(device, path))
  await device.engine.created(full(device, path), true)
}
async function note(device: FreshDevice, path: string, words: string) {
  await device.disk.write(full(device, path), words)
  await device.engine.created(full(device, path), false, words)
}
async function move(device: FreshDevice, from: string, to: string) {
  const [was, now] = [full(device, from), full(device, to)]
  await device.engine.moving(was, now, () => device.disk.move(was, now))
}
async function bin(device: FreshDevice, path: string) {
  const at = full(device, path)
  const inside = (one: string) => one === at || one.startsWith(`${at}/`)
  const folders = [...device.disk.folders].filter(inside)
  const files = [...device.disk.files].filter(([one]) => inside(one))
  await device.engine.removing(at, async () => {
    await device.disk.remove(at)
    return path
  })
  return async (beside: string) => {
    const to = full(device, (await device.disk.exists(at)) ? beside : path)
    for (const one of folders) await device.disk.mkdir(`${to}${one.slice(at.length)}`)
    for (const [one, text] of files) await device.disk.write(`${to}${one.slice(at.length)}`, text)
    expect(await device.engine.restored(to, path)).toBe(true)
  }
}
type Gap = 'in flight' | 'answer lost'
async function joining(
  gap: Gap,
  act: (here: FreshDevice) => Promise<void>,
  theirs: 'here' | 'there' = 'there',
  ahead: (here: FreshDevice) => Promise<void> = () => Promise.resolve(),
) {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  let during: (() => Promise<void>) | null = null
  const heard = async (device: string, route: Route, body: Uint8Array) => {
    const answer = await account.handle(device, route, body)
    const now = route === 'ops' ? during : null
    if (!now) return answer
    during = null
    if (gap === 'answer lost') throw new Error('the answer was lost')
    await now()
    return answer
  }
  const here = await freshDevice({ handle: heard }, 'here')
  const there = await freshDevice(account, 'there')
  for (const one of [here, there]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
  await passes(here, there)
  const maker = theirs === 'there' ? there : await freshDevice(account, 'here')
  if (maker !== there) expect(await firstPass(maker.engine.core, maker.space(), null)).toBe(true)
  await folder(maker, 'Work')
  await folder(maker, 'Work/Sub')
  await note(maker, 'Work/Same.md', 'mk1z same\n')
  await note(maker, 'Work/Sub/Theirs.md', 'mk2z theirs\n')
  await passes(maker)
  await folder(here, 'Work')
  await folder(here, 'Work/Sub')
  await note(here, 'Work/Same.md', 'mk1z same\n')
  await note(here, 'Work/Sub/Mine.md', 'mk3z mine\n')
  await move(here, 'Plan.md', 'Work/Plan.md')
  await ahead(here)
  const acted = () => act(here)
  during = acted
  await here.engine.pass('sim').catch(() => undefined)
  if (gap === 'answer lost') await acted()
  await passes(here, there)
  const tree = async () => {
    await passes(here, there)
    const { entries } = await account.view()
    const byId = new Map(entries.map((one) => [one.id, one]))
    const path = (id: string): string => {
      const one = byId.get(id)
      if (!one) return '?'
      return one.parent === null ? one.name : `${path(one.parent)}/${one.name}`
    }
    const paths = entries.map((one) => path(one.id)).sort()
    for (const one of [here, there]) {
      const root = `${one.space().row.root}/`
      const held = [...one.disk.folders, ...one.disk.files.keys()].filter((at) => at.startsWith(root) && at !== root)
      expect(held.map((at) => at.slice(root.length)).sort()).toEqual(paths)
    }
    return paths
  }
  return { here, there, tree }
}
const THEIRS = ['Work', 'Work/Same.md', 'Work/Sub', 'Work/Sub/Theirs.md']
const mine = (at: string) => [at, `${at}/Plan.md`, `${at}/Same.md`, `${at}/Sub`, `${at}/Sub/Mine.md`]
const sorted = (...paths: string[]) => paths.sort()
describe.each(['in flight', 'answer lost'] as const)(
  'a new folder acted on while the account joins it to one of its name, %s (lxorb/orden-issues#2033)',
  (gap) => {
    test.each(['there', 'here'] as const)('deleted, takes only what it held; the other made %s', async (theirs) => {
      let restore = (_: string) => Promise.resolve()
      const { tree } = await joining(
        gap,
        async (here) => {
          restore = await bin(here, 'Work')
        },
        theirs,
      )
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS))
      await restore('Work 2')
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS, ...mine('Work 2')))
    })
    test('deleted and put back at once, loses nothing', async () => {
      const { tree } = await joining(gap, async (here) => {
        const restore = await bin(here, 'Work')
        await restore('Work 2')
      })
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS, ...mine('Work 2')))
    })
    test('renamed, leaves the other its name', async () => {
      const { tree } = await joining(gap, (here) => move(here, 'Work', 'Taxes'))
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS, ...mine('Taxes')))
    })
    test('renamed, takes along a note put in it, deleted and put back before it was sent', async () => {
      const { tree } = await joining(
        gap,
        (here) => move(here, 'Work', 'Taxes'),
        'there',
        async (here) => {
          await move(here, 'Ideas.md', 'Work/Ideas.md')
          const restore = await bin(here, 'Work/Ideas.md')
          await restore('Work/Ideas.md')
        },
      )
      expect(await tree()).toEqual(sorted(...THEIRS, ...mine('Taxes'), 'Taxes/Ideas.md'))
    })
    test('renamed and deleted, leaves the other alone', async () => {
      const { tree } = await joining(gap, async (here) => {
        await move(here, 'Work', 'Taxes')
        await bin(here, 'Taxes')
      })
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS))
    })
    test('moved, leaves the other in its place', async () => {
      const { tree } = await joining(gap, async (here) => {
        await folder(here, 'Old')
        await move(here, 'Work', 'Old/Work')
      })
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS, 'Old', ...mine('Old/Work')))
    })
    test('a folder in it deleted, takes only what that held', async () => {
      const { tree } = await joining(gap, async (here) => {
        await bin(here, 'Work/Sub')
      })
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS, 'Work/Plan.md'))
    })
    test('a note in it deleted, leaves the other its own', async () => {
      const { tree } = await joining(gap, async (here) => {
        await bin(here, 'Work/Same.md')
        await bin(here, 'Work/Sub/Mine.md')
      })
      expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS, 'Work/Plan.md'))
    })
  },
)
test('a folder joined and shown is deleted whole (lxorb/orden-issues#2033)', async () => {
  const { here, tree } = await joining('in flight', () => Promise.resolve())
  expect(await tree()).toEqual(sorted('Ideas.md', ...THEIRS, 'Work/Plan.md', 'Work/Sub/Mine.md'))
  await bin(here, 'Work')
  expect(await tree()).toEqual(['Ideas.md'])
})
describe('a folder made under the name the account gave another of this device (seed 1039019400)', () => {
  async function namesakes(...acts: ((here: FreshDevice) => Promise<unknown>)[]) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const during = [...acts]
    const heard = async (device: string, route: Route, body: Uint8Array) => {
      const answer = await account.handle(device, route, body)
      if (route === 'ops' && device === 'here') await during.shift()?.(here)
      return answer
    }
    const here = await freshDevice({ handle: heard }, 'here')
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const rename = { op: 'there.1', t: 'rename', id: 'n2', name: 'work', seen: 2 }
    await account.handle('there', 'ops', frame({ ops: [rename] }))
    await folder(here, 'Work')
    await move(here, 'Plan.md', 'Work/Plan.md')
    await passes(here)
    expect(during).toEqual([])
    return (await account.view()).entries.map((one) => one.name).sort()
  }
  test('deleted at once, leaves that one', async () => {
    const names = await namesakes(
      (here) => folder(here, 'Work 2'),
      (here) => bin(here, 'Work 2'),
    )
    expect(names).toEqual(['Plan.md', 'Work 2', 'work'])
  })
  test('stays with what is in it when that one is deleted', async () => {
    const names = await namesakes(async (here) => {
      await folder(here, 'Work 2')
      await folder(here, 'Work 2/Sub')
      await bin(here, 'Work')
    })
    expect(names).toEqual(['Sub', 'Work 3', 'work'])
  })
})
describe('a new folder named as the account numbers another of this device (lxorb/orden-issues#2040)', () => {
  test.each(['deleted', 'kept'])('keeps what is in it, the other one %s', async (how) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here')
    const there = await freshDevice(account, 'there')
    for (const one of [here, there]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await folder(here, 'Old')
    await passes(here, there)
    await folder(there, 'Work')
    await passes(there)
    await move(here, 'Old', 'Work')
    await folder(here, 'Work 2')
    await move(here, 'Plan.md', 'Work 2/Plan.md')
    if (how === 'deleted') await bin(here, 'Work')
    await passes(here, there)
    const { entries } = await account.view()
    const names = ['Ideas.md', 'Plan.md', 'Work', ...(how === 'deleted' ? [] : ['Work 2']), 'Work 3']
    expect(entries.map((one) => one.name).sort()).toEqual(names)
    const holder = entries.find((one) => one.id === entries.find((two) => two.id === 'n1')?.parent)
    expect(entries.filter((one) => one.parent === holder?.id)).toHaveLength(1)
  })
})
describe('a new file acted on while the account joins it to the same file it has (lxorb/orden-issues#2033)', () => {
  const cases = [
    ['deleted', (here: FreshDevice) => here.engine.removing(full(here, 'a.png'), () => gone(here, 'a.png')), ['a.png']],
    ['renamed', (here: FreshDevice) => move(here, 'a.png', 'b.png'), ['a.png', 'b.png']],
  ] as const
  async function gone(device: FreshDevice, path: string) {
    await device.disk.remove(full(device, path))
    return path
  }
  test.each(cases)('%s, leaves that one alone', async (_, act, names) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const hashes = new Map<string, string>()
    Object.assign(account, { hashOf: (id: string) => hashes.get(id) })
    let during: (() => Promise<unknown>) | null = null
    const heard = async (device: string, route: Route, body: Uint8Array) => {
      const ops = route === 'ops' ? (opsRequestOf(unframe(body))?.ops ?? []) : []
      for (const op of ops) if (op.t === 'create' && op.kind === 'file' && op.hash) hashes.set(op.id, op.hash)
      const answer = await account.handle(device, route, body)
      const now = ops.length ? during : null
      if (now) during = null
      await now?.()
      return answer
    }
    const blobs = (disk: MemoryDisk) => ({
      read: (path: string) => disk.readBytes(path),
      write: (path: string, bytes: Uint8Array) => disk.writeBytes(path, bytes),
      hash: (bytes: Uint8Array) => Promise.resolve(`h-${new TextDecoder().decode(bytes)}`),
      up: () => Promise.resolve(true),
      down: () => Promise.resolve(new TextEncoder().encode('png')),
      replace: () => Promise.resolve(null),
    })
    const here = await freshDevice({ handle: heard }, 'here', {}, () => undefined, blobs)
    const there = await freshDevice({ handle: heard }, 'there', {}, () => undefined, blobs)
    for (const one of [here, there]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await passes(here, there)
    for (const one of [there, here]) {
      await one.disk.writeBytes(full(one, 'a.png'), new TextEncoder().encode('png'))
      await one.engine.created(full(one, 'a.png'), false)
      if (one === here) during = () => act(here)
      await one.engine.pass('sim')
    }
    expect(during).toBeNull()
    await passes(here, there)
    const { entries } = await account.view()
    expect(entries.flatMap((one) => (one.kind === 'file' ? [one.name] : [])).sort()).toEqual(names)
  })
})
