import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { Cadence, nextPassIn } from '../src/cadence'
import { manages } from '../src/manages'
import { hubDeviceOf, madeDeviceId } from '../src/made-device'
import { accountOver } from '../src/transport'
import { portProvided, WELCOME, WELCOME_NAME } from '@orden/contracts'
import {
  act,
  apart,
  CALM,
  Clock,
  crowded,
  markersIn,
  ownUnsent,
  pass,
  Random,
  ReferenceAccount,
  type Report,
  SEEDED,
  sha256,
  simulate,
  type Step,
} from '@orden/sync-core/sim'
import { MemoryDisk, MemoryStore, type World } from '../src/api'
import * as Y from 'yjs'
import { firstPass, type LeftKnown } from '../src/migrate'
import { madeTwice } from '../src/twins'
import { SpaceState } from '../src/places'
import { type EntryRow } from '../src/store'
import {
  askedThrough,
  entryRow,
  engineDevice,
  feedThrough,
  type FreshDevice,
  freshDevice,
  restarted,
  spaceRow,
  movingName,
} from './sim-device'
import { keptOf, moves, noneKept, removes } from './early-acts'
import { memoryStorage } from '../../../../test/storage'
import { bytesOf } from './test-world'
import { noteOf } from './note-of'

const settle: Step = { t: 'wait', ticks: 40 }
function road(script: readonly Step[]): Promise<Report> {
  return simulate({
    seed: 7,
    devices: 2,
    faults: CALM,
    script,
    device: engineDevice,
  })
}
function textOf(report: Report, name: string): string {
  const entry = report.account.entries.find((one) => one.name === name)
  return entry ? (report.account.texts[entry.id] ?? '') : ''
}
const PLAN = 0
const SHELL = ['workspace/', 'account.svelte', 'settings/', 'tauri', 'stored', 'api', 'new-tab']
function sources(folder: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) out.push(...sources(path))
    else if (/\.(?:ts|svelte)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(path)
  }
  return out
}
describe('the module stands on its own', () => {
  test('its api loads with no port bound, and binds nothing itself', () => {
    expect(portProvided('sync.workspace')).toBe(false)
    expect(new MemoryStore('d').rows('spaces')).toEqual([])
    expect(new MemoryDisk().files.size).toBe(0)
  })
  test('reaches the shell and the host only through ports', () => {
    const reaching: string[] = []
    for (const file of sources(join(import.meta.dirname, '../src'))) {
      const text = readFileSync(file, 'utf8')
      for (const match of text.matchAll(/from\s+'(\.\.\/\.\.\/[^']+)'|import\('(\.\.\/\.\.\/[^']+)'\)/g)) {
        const target = (match[1] ?? match[2] ?? '').slice('../../'.length)
        if (SHELL.some((one) => target === one || target.startsWith(one)))
          reaching.push(`${file.slice(file.lastIndexOf('/') + 1)} -> ${target}`)
      }
    }
    expect(reaching).toEqual([])
  })
})
describe('a device that has never synced', () => {
  test('reads the whole tree from the feed at cursor 0, and writes every note to its disk', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'fresh-empty')
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const names = [...here.space().entries.values()].map((one) => one.name).sort()
    expect(names).toEqual(SEEDED.map((one) => one.name).sort())
    for (const note of SEEDED) {
      expect(here.space().entries.get(note.id)?.name).toBe(note.name)
      expect(here.disk.files.get(`/fresh/fresh-empty/${note.name}`)).toBe(note.text)
    }
    expect(here.space().outbox).toEqual([])
  })
  test('whose disk already holds the notes claims them at their place, and makes nothing twice', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const files = Object.fromEntries(SEEDED.map((one) => [one.name, one.text]))
    const here = await freshDevice(account, 'fresh-held', files)
    const before = (await account.view()).entries.map((one) => one.id).sort()
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const after = await account.view()
    expect(after.entries.map((one) => one.id).sort()).toEqual(before)
    expect(after.entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md'])
    for (const note of SEEDED) expect(here.space().knownAt(note.name)?.id).toBe(note.id)
    expect(here.disk.files.size).toBe(SEEDED.length)
    expect(here.space().outbox).toEqual([])
  })
  test('deletes a note it knew that its listing misses, and none while the folder cannot be listed', async () => {
    const lists: NonNullable<World['list']>[] = [
      () => Promise.resolve([{ path: 'Ideas.md', dir: false }]),
      () => Promise.reject(new Error('scan')),
      () => Promise.resolve(null),
    ]
    const left: string[][] = []
    for (const list of lists) {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await freshDevice(account, 'here', { 'Ideas.md': SEEDED[1]?.text ?? '' })
      const { core } = here.engine
      here.world.list = list
      const known = SEEDED.map(async (one) => [
        one.name,
        { id: one.id, version: 1, hash: await core.world.digest(one.text) },
      ])
      const v1 = {
        cursor: 100,
        rootId: 'disk',
        notes: Object.fromEntries(await Promise.all(known)) as LeftKnown['notes'],
      }
      const done = await firstPass(core, here.space(), v1).catch(() => false)
      if (!done) expect(here.space().outbox).toEqual([])
      for (let round = 0; round < 4; round += 1) await here.engine.pass('sim')
      left.push(Object.keys((await account.view()).texts).sort())
    }
    expect(left).toEqual([['n2'], ['n1', 'n2'], ['n1', 'n2']])
  })
})
describe('a name made twice', () => {
  function row(id: string, name: string, local: string, hash: string, deleted = false): EntryRow {
    return entryRow({ id, kind: 'file', name, local_path: local, file_key: hash, written_hash: hash, deleted })
  }
  function space(rows: EntryRow[]) {
    return new SpaceState(spaceRow('s', '/r', 9), rows, [], 'd', {
      platform: 'linux',
      foldsCase: true,
    } as never)
  }
  test('a numbered twin goes back to its name once the original is gone with the same bytes', () => {
    expect(
      madeTwice(space([row('a', 'Photo.png', '', 'p1', true), row('b', 'Photo 2.png', 'Photo 2.png', 'p1')])),
    ).toEqual([{ from: 'Photo 2.png', to: 'Photo.png' }])
  })
  test('a numbered name the reader chose, or other bytes, is kept', () => {
    expect(madeTwice(space([row('b', 'Plan 2.pdf', 'Plan 2.pdf', 'h1')]))).toEqual([])
    expect(
      madeTwice(space([row('a', 'Plan.pdf', '', 'old', true), row('b', 'Plan 2.pdf', 'Plan 2.pdf', 'new')])),
    ).toEqual([])
  })
  test('two notes of one name made apart are two notes, the second numbered', async () => {
    const make = (device: number, marker: string): Step => ({
      t: 'act',
      device,
      action: { t: 'create', folder: null, name: 'Untitled.md', words: marker },
    })
    const report = await road([
      { t: 'offline', device: 0 },
      make(0, 'mk201z'),
      make(1, 'mk202z'),
      { t: 'pass', device: 1 },
      settle,
      { t: 'online', device: 0 },
      { t: 'pass', device: 0 },
      settle,
    ])
    expect(report.failures).toEqual([])
    expect(report.account.entries.map((one) => one.name).sort()).toEqual([
      'Ideas.md',
      'Plan.md',
      'Untitled 2.md',
      'Untitled.md',
    ])
  })
})
describe('offline, then back', () => {
  test('what was typed offline waits in the outbox and goes up on the first pass online', async () => {
    const report = await road([
      { t: 'offline', device: 0 },
      { t: 'act', device: 0, action: { t: 'type', note: PLAN, at: 0, words: 'mk401z' } },
      { t: 'pass', device: 0 },
      settle,
      { t: 'online', device: 0 },
      { t: 'pass', device: 0 },
      settle,
    ])
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Plan.md'))).toContain('mk401z')
  })
  test('an edit made offline and one made elsewhere merge character by character, with no copy', async () => {
    const report = await road([
      { t: 'offline', device: 0 },
      { t: 'act', device: 0, action: { t: 'type', note: PLAN, at: 0, words: 'mk101z' } },
      { t: 'act', device: 1, action: { t: 'type', note: PLAN, at: 1, words: 'mk102z' } },
      { t: 'pass', device: 1 },
      settle,
      { t: 'online', device: 0 },
      { t: 'pass', device: 0 },
      settle,
    ])
    expect(report.failures).toEqual([])
    expect(report.held).toBe(0)
    expect(markersIn(textOf(report, 'Plan.md'))).toEqual(expect.arrayContaining(['mk101z', 'mk102z']))
    expect(report.account.entries.filter((one) => one.name.includes('from another'))).toEqual([])
  })
})
describe('a delete heard from the account', () => {
  const gone = (target: number): Step => act(1, { t: 'delete', target })
  const FOLDER: Step[] = [
    act(1, { t: 'mkdir', folder: null, name: 'Work' }),
    act(1, { t: 'create', folder: 0, name: 'Inside.md', words: 'Inside the folder.' }),
    pass(1),
    settle,
    pass(0),
    settle,
  ]
  const WORK = 0
  const INSIDE = 0
  const back = (report: Report) => {
    const work = report.account.entries.find((one) => one.name === 'Work')
    return { work, inside: report.account.entries.find((one) => one.name === 'Inside.md') }
  }
  test('of a note written here meanwhile brings the note back with these words', async () => {
    const report = await road(
      apart([act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk901z' })], [gone(PLAN)], pass(1), settle),
    )
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Plan.md'))).toEqual(['mk901z'])
  })
  test('of a note another program changed here meanwhile brings the note back with that change', async () => {
    const report = await road(
      apart([act(0, { t: 'edit-file', note: PLAN, at: 0.2, words: 'mk921z', cut: 0 })], [gone(PLAN)], pass(1), settle),
    )
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Plan.md'))).toEqual(['mk921z'])
  })
  test('of a folder, with nothing written here, takes the folder and what it held', async () => {
    const report = await road([...FOLDER, ...apart([], [gone(WORK)], pass(1), settle)])
    expect(report.failures).toEqual([])
    expect(report.account.entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md'])
  })
  test('of a folder whose note was written here meanwhile brings both back with these words', async () => {
    const report = await road([
      ...FOLDER,
      ...apart([act(0, { t: 'type', note: INSIDE, at: 1, words: 'mk911z' })], [gone(WORK)], pass(1), settle),
    ])
    expect(report.failures).toEqual([])
    const { work, inside } = back(report)
    expect(work?.kind).toBe('folder')
    expect(inside?.parent).toBe(work?.id)
    expect(markersIn(textOf(report, 'Inside.md'))).toEqual(['mk911z'])
  })
  test('of a folder a note was made in meanwhile keeps that note and its words', async () => {
    const report = await road([
      ...FOLDER,
      ...apart(
        [act(0, { t: 'create', folder: 0, name: 'Later.md', words: 'Made later mk912z' })],
        [gone(WORK)],
        pass(1),
        settle,
      ),
    ])
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Later.md'))).toEqual(['mk912z'])
  })
  test('of a canvas changed here meanwhile brings the canvas back with that change', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    const here = await freshDevice(account, 'here')
    for (const one of [there, here]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    const board = (text: string) =>
      JSON.stringify({ nodes: [{ id: 'a', type: 'text', text, x: 0, y: 0, width: 100, height: 50 }], edges: [] })
    const at = (one: FreshDevice) => `${one.space().row.root}/Board.canvas`
    await there.disk.typed(at(there), board('first'))
    await there.engine.created(at(there), false, board('first'))
    await there.engine.pass('sim')
    await here.engine.pass('sim')
    expect(here.disk.files.get(at(here))).toContain('first')
    const id = there.engine.entryAt(at(there))?.id ?? ''
    await here.disk.typed(at(here), board('mk941z'))
    await here.engine.foreign(at(here))
    await there.engine.removing(at(there), async () => {
      await there.disk.remove(at(there))
      return id
    })
    await there.engine.pass('sim')
    expect((await account.view()).entries.map((one) => one.name)).not.toContain('Board.canvas')
    await here.engine.pass('sim')
    await there.engine.pass('sim')
    expect((await account.view()).entries.find((one) => one.id === id)?.name).toBe('Board.canvas')
    expect(here.disk.files.get(at(here))).toContain('mk941z')
    expect(there.disk.files.get(at(there))).toContain('mk941z')
  })
})
describe('words the account refuses once the space is only read here (#2249)', () => {
  async function lowered(name: string, first: string, mine: string) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const reading = { on: false }
    const member = await freshDevice(account, 'member', {}, (route, body) =>
      reading.on && route === 'push'
        ? { docs: (body as { docs: { id: string }[] }).docs.map(({ id }) => ({ id, refused: 'role' })) }
        : undefined,
    )
    const owner = await freshDevice(account, 'owner')
    for (const one of [owner, member]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    const at = (one: FreshDevice) => `${one.space().row.root}/${name}`
    if (!owner.disk.files.has(at(owner))) {
      await owner.disk.typed(at(owner), first)
      await owner.engine.created(at(owner), false, first)
      await owner.engine.pass('sim')
      await member.engine.pass('sim')
    }
    const theirs = member.disk.files.get(at(member))
    await member.disk.typed(at(member), mine)
    await member.engine.foreign(at(member))
    reading.on = true
    await member.engine.pass('sim')
    return { member, theirs, file: at(member) }
  }
  const board = (text: string) =>
    JSON.stringify({ nodes: [{ id: 'a', type: 'text', text, x: 0, y: 0, width: 100, height: 50 }], edges: [] })
  test.each([
    ['Plan.md', '', 'Written here while away mk951z\n'],
    ['Board.canvas', board('first'), board('mk952z')],
    ['Book.pages', board('first'), board('mk953z')],
  ])('in %s go to this device’s Recently deleted', async (name, first, mine) => {
    const { member, theirs, file } = await lowered(name, first, mine)
    const marker = markersIn(mine)[0] ?? ''
    expect(member.disk.trashed.map((one) => one.path)).toEqual([file])
    expect(member.disk.trashed[0]?.text).toContain(marker)
    expect(member.disk.files.get(file)).toBe(theirs)
    expect(member.engine.core.hasPending(member.engine.entryAt(file)?.id ?? '')).toBe(false)
  })
})
describe('how soon what changed here goes up (#2280)', () => {
  test('a change to the tree starts a pass at once, and one made during a pass starts the next as it ends', async () => {
    const runs: (() => void)[] = []
    const cadence = new Cadence({
      run: () => new Promise<void>((done) => runs.push(done)),
      owed: () => true,
      fire: () => undefined,
      next: () => null,
      unsent: () => false,
    })
    cadence.go()
    expect(runs).toHaveLength(1)
    cadence.go()
    expect(runs).toHaveLength(1)
    runs[0]?.()
    await new Promise((settled) => setTimeout(settled, 0))
    expect(runs).toHaveLength(2)
    cadence.stop()
  })
  test('while the account answers and the hub is not open, the next pass is never more than 5 s away', () => {
    for (let quiet = 0; quiet <= 8; quiet += 1) {
      const at = nextPassIn({
        waiting: false,
        local: false,
        hubOpen: false,
        hidden: false,
        online: true,
        quiet,
        failed: 0,
        vain: 0,
        sinceRound: 0,
      })
      expect(at).toBeLessThanOrEqual(5_000)
    }
  })
})
describe('the device a request names (#2280)', () => {
  test('is the one the hub says hello with, so a push from one of two devices on one session is told apart', async () => {
    const kept = 'f00dfeedcafe1234'
    const asked: Request[] = []
    await accountOver({
      base: 'https://sync.test',
      signIn: () => ({ stands: () => true, lend: (to) => to('it'), ask: (question) => question('it') }),
      device: () => 'Laptop',
      deviceId: () => hubDeviceOf(kept, 'u1'),
      fetch: (request) => {
        asked.push(request)
        return Promise.resolve(new Response('', { status: 503 }))
      },
    }).ask('push', { docs: [] }, 's')
    expect(asked[0]?.headers.get('x-orden-device-id')).toBe(kept)
    vi.stubGlobal('localStorage', memoryStorage())
    try {
      expect(hubDeviceOf('not ok!', 'u1')).toBe(madeDeviceId('u1'))
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
describe('every file the app writes in a space (#2301)', () => {
  test('a new binary file in a folder the account has not seen goes up as the folder and the file, bytes and all', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const kept = new Map<string, Uint8Array>()
    const hashes = new Map<string, string>()
    const heard = (route: string, body: unknown) => {
      if (route !== 'ops') return undefined
      for (const op of (body as { ops: { t: string; id: string; hash?: string }[] }).ops) {
        if (op.t === 'create' && op.hash) hashes.set(op.id, op.hash)
      }
      return undefined
    }
    const blobs = (disk: MemoryDisk) => ({
      read: (path: string) => disk.readBytes(path),
      write: (path: string, bytes: Uint8Array) => disk.writeBytes(path, bytes),
      hash: (bytes: Uint8Array) => Promise.resolve(`h-${new TextDecoder().decode(bytes)}`),
      up: (hash: string, bytes: Uint8Array) => Promise.resolve(void kept.set(hash, bytes)).then(() => true),
      down: (_space: string, id: string) => Promise.resolve(kept.get(hashes.get(id) ?? '') ?? null),
      replace: () => Promise.resolve(null),
    })
    const here = await freshDevice(account, 'here', {}, heard, blobs)
    const there = await freshDevice(account, 'there', {}, heard, blobs)
    for (const one of [here, there]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    const made = `${here.space().row.root}/assets/minutes.pdf`
    await here.disk.writeBytes(made, new TextEncoder().encode('%PDF minutes'))
    await here.engine.created(made, false)
    await here.engine.pass('sim')
    await there.engine.pass('sim')
    const entries = (await account.view()).entries
    const folder = entries.find((one) => one.name === 'assets')
    expect(folder?.kind).toBe('folder')
    expect(entries.find((one) => one.name === 'minutes.pdf')).toMatchObject({ kind: 'file', parent: folder?.id })
    const arrived = await there.disk.readBytes(`${there.space().row.root}/assets/minutes.pdf`)
    expect(new TextDecoder().decode(arrived ?? new Uint8Array())).toBe('%PDF minutes')
  })
})
describe('two folders of one name made apart on two devices (#2254)', () => {
  const mkdir = (device: number, name: string, folder: number | null = null): Step =>
    act(device, { t: 'mkdir', folder, name })
  const note = (device: number, name: string, words: string, folder = 0): Step =>
    act(device, { t: 'create', folder, name, words })
  const held = (report: Report) => {
    const live = new Map(report.account.entries.map((one) => [one.id, one]))
    const pathOf = (id: string | null): string => {
      const one = id === null ? undefined : live.get(id)
      return one ? (one.parent === null ? one.name : `${pathOf(one.parent)}/${one.name}`) : ''
    }
    return report.account.entries.map((one) => pathOf(one.id)).sort()
  }
  test('are one folder holding the notes of both, with no " 2"', async () => {
    const report = await road(
      apart(
        [mkdir(0, 'Ideas'), note(0, 'Away idea.md', 'away mk971z')],
        [mkdir(1, 'Ideas'), note(1, 'Here idea.md', 'here mk972z')],
        pass(1),
        settle,
      ),
    )
    expect(report.failures).toEqual([])
    expect(held(report)).toEqual(['Ideas', 'Ideas.md', 'Ideas/Away idea.md', 'Ideas/Here idea.md', 'Plan.md'])
    expect(markersIn(textOf(report, 'Away idea.md'))).toEqual(['mk971z'])
    expect(markersIn(textOf(report, 'Here idea.md'))).toEqual(['mk972z'])
  })
  test('nested, are one folder at each depth', async () => {
    const report = await road(
      apart([mkdir(0, 'Ideas'), mkdir(0, 'Sub', 0)], [mkdir(1, 'Ideas'), mkdir(1, 'Sub', 0)], pass(1), settle),
    )
    expect(report.failures).toEqual([])
    expect(held(report)).toEqual(['Ideas', 'Ideas.md', 'Ideas/Sub', 'Plan.md'])
  })
  test('number only the notes inside whose names meet', async () => {
    const report = await road(
      apart(
        [mkdir(0, 'Ideas'), note(0, 'Idea.md', 'away mk973z')],
        [mkdir(1, 'Ideas'), note(1, 'Idea.md', 'here mk974z')],
        pass(1),
        settle,
      ),
    )
    expect(report.failures).toEqual([])
    expect(held(report)).toEqual(['Ideas', 'Ideas.md', 'Ideas/Idea 2.md', 'Ideas/Idea.md', 'Plan.md'])
  })
  test('a folder renamed on one device takes the note made in it on the other, as itself', async () => {
    const report = await road([
      mkdir(1, 'Ideas'),
      pass(1),
      settle,
      pass(0),
      settle,
      ...apart(
        [note(0, 'Later.md', 'later mk975z')],
        [act(1, { t: 'rename', target: 0, name: 'Plans' })],
        pass(1),
        settle,
      ),
    ])
    expect(report.failures).toEqual([])
    expect(held(report)).toEqual(['Ideas.md', 'Plan.md', 'Plans', 'Plans/Later.md'])
    expect(markersIn(textOf(report, 'Later.md'))).toEqual(['mk975z'])
  })
})
describe('who may rename a space (#2325)', () => {
  test('its owner and its admins manage it, a writer or a reader does not', () => {
    expect(manages({ role: 'owner' })).toBe(true)
    expect(manages({ role: 'write', admin: true })).toBe(true)
    expect(manages({ role: 'write' })).toBe(false)
    expect(manages({ role: 'read' })).toBe(false)
  })
})
describe('words kept at sign-out (#2334)', () => {
  test('reach the account when the same account signs in again, with a fresh store over the same folder', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const before = await freshDevice(account, 'here')
    expect(await firstPass(before.engine.core, before.space(), null)).toBe(true)
    await before.engine.pass('sim')
    const root = before.space().row.root
    const plan = `${root}/Plan.md`
    await before.disk.typed(plan, `${before.disk.files.get(plan) ?? ''}Written offline before signing out mk981z\n`)
    await before.engine.foreign(plan)
    const fresh = `${root}/Fresh.md`
    await before.disk.typed(fresh, '# Fresh\n\nMade offline before signing out mk982z\n')
    await before.engine.created(fresh, false, '# Fresh\n\nMade offline before signing out mk982z\n')
    expect(before.engine.waiting('sim')).toBe(true)
    before.engine.stop()
    const kept = Object.fromEntries(
      [...before.disk.files]
        .filter(([path]) => path.startsWith(`${root}/`))
        .map(([path, text]) => [path.slice(root.length + 1), text]),
    )
    const again = await freshDevice(account, 'here', kept)
    expect(await firstPass(again.engine.core, again.space(), null)).toBe(true)
    await again.engine.pass('sim')
    const view = await account.view()
    const textOn = (name: string) => view.texts[view.entries.find((one) => one.name === name)?.id ?? ''] ?? ''
    expect(markersIn(textOn('Plan.md'))).toEqual(['mk981z'])
    expect(markersIn(textOn('Fresh.md'))).toEqual(['mk982z'])
  })
})
describe('a binary file the app rewrites in a space (#2301)', () => {
  test('sends its new bytes to the account once the engine is told it changed', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const kept = new Map<string, Uint8Array>()
    const replaced: string[] = []
    const blobs = (disk: MemoryDisk) => ({
      read: (path: string) => disk.readBytes(path),
      write: (path: string, bytes: Uint8Array) => disk.writeBytes(path, bytes),
      hash: (bytes: Uint8Array) => Promise.resolve(`h-${new TextDecoder().decode(bytes)}`),
      up: (hash: string, bytes: Uint8Array) => Promise.resolve(void kept.set(hash, bytes)).then(() => true),
      down: () => Promise.resolve(null),
      replace: (_space: string, _id: string, hash: string) => {
        replaced.push(hash)
        return Promise.resolve({ ok: true as const, seq: 9 })
      },
    })
    const here = await freshDevice(account, 'here', {}, () => undefined, blobs)
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const path = `${here.space().row.root}/assets/minutes.pdf`
    await here.disk.writeBytes(path, new TextEncoder().encode('%PDF first'))
    await here.engine.created(path, false)
    await here.engine.pass('sim')
    await here.disk.writeBytes(path, new TextEncoder().encode('%PDF second'))
    await here.engine.foreign(path)
    await here.engine.pass('sim')
    expect(replaced).toEqual(['h-%PDF second'])
    expect(new TextDecoder().decode(kept.get('h-%PDF second'))).toBe('%PDF second')
  })
})
describe('words written to a note on this disk that the engine has not read yet (#2351)', () => {
  async function pair() {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const desk = await freshDevice(account, 'desk')
    const web = await freshDevice(account, 'web')
    for (const one of [desk, web]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    const at = (one: FreshDevice) => `${one.space().row.root}/Plan.md`
    const base = SEEDED[0]?.text ?? ''
    const textOn = async () => {
      const view = await account.view()
      return view.texts[view.entries.find((one) => one.name === 'Plan.md')?.id ?? ''] ?? ''
    }
    const fromWeb = async () => {
      await web.disk.typed(at(web), `${base}web added something else\n`)
      await web.engine.foreign(at(web))
      await web.engine.pass('sim')
    }
    return { desk, web, at, base, textOn, fromWeb }
  }
  test('are folded in, not written over, when the account’s words come down', async () => {
    const { desk, at, base, textOn, fromWeb } = await pair()
    await fromWeb()
    await desk.disk.typed(at(desk), `a line from the desk\n${base}`)
    await desk.engine.pass('sim')
    await desk.engine.pass('sim')
    expect(desk.disk.files.get(at(desk))).toContain('a line from the desk')
    expect(desk.disk.files.get(at(desk))).toContain('web added something else')
    expect(await textOn()).toContain('a line from the desk')
  })
  test('are folded in, not written over, when a push of this device’s own words meets the account’s', async () => {
    const { desk, at, base, textOn, fromWeb } = await pair()
    await desk.disk.typed(at(desk), `a line from the desk\n${base}`)
    await desk.engine.foreign(at(desk))
    await fromWeb()
    await desk.disk.typed(at(desk), `a later desk line\na line from the desk\n${base}`)
    await desk.engine.pass('sim')
    await desk.engine.pass('sim')
    const here = desk.disk.files.get(at(desk)) ?? ''
    expect(here).toContain('a later desk line')
    expect(here).toContain('web added something else')
    const there = await textOn()
    expect(there).toContain('a later desk line')
    expect(there).toContain('a line from the desk')
    expect(there).toContain('web added something else')
  })
})
describe('a space met at sign-in whose notes differ on each side (#2371)', () => {
  test('ends with both texts on the account and on this device, and holds nothing back', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const mine = '# Plan\n\nwritten on this device before signing in\n'
    const here = await freshDevice(account, 'here', { 'Plan.md': mine, 'Mine.md': 'only on this device\n' })
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    await here.engine.pass('sim')
    const view = await account.view()
    const there = view.entries.map((one) => view.texts[one.id] ?? '')
    const disk = [...here.disk.files.values()]
    for (const text of [mine, 'only on this device\n', ...SEEDED.map((one) => one.text)]) {
      expect(there).toContain(text)
      expect(disk).toContain(text)
    }
    expect(here.engine.core.held.size).toBe(0)
    expect(view.texts[SEEDED[PLAN]?.id ?? '']).toBe(SEEDED[PLAN]?.text)
  })
  test('keeps one welcome note, the account’s, unless somebody wrote in the one here', async () => {
    const theirs = '# Welcome to Orden\n\nin your account\n'
    for (const [mine, both] of [
      [WELCOME, false],
      [`${WELCOME}mine\n`, true],
    ] as const) {
      const account = new ReferenceAccount(new Clock(), [{ id: 'n1', name: WELCOME_NAME, text: theirs }])
      const here = await freshDevice(account, 'here', { [WELCOME_NAME]: mine })
      expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
      await here.engine.pass('sim')
      const kept = both ? [theirs, mine] : [theirs]
      expect([...here.disk.files.values()].sort()).toEqual(kept.sort())
      expect(Object.values((await account.view()).texts).sort()).toEqual(kept.sort())
    }
  })
  test('a binary file with other bytes on each side ends with both on the account and on this device', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const kept = new Map<string, Uint8Array>()
    const hashes = new Map<string, string>()
    const answers = (device: string) => (route: string, body: unknown) => {
      if (route === 'ops') {
        for (const op of (body as { ops: { t: string; id: string; hash?: string }[] }).ops) {
          if (op.t === 'create' && op.hash) hashes.set(op.id, op.hash)
        }
        return undefined
      }
      if (route !== 'feed') return undefined
      return feedThrough(account, device, body).then((reply) => {
        const page = reply as { items: { id: string; kind: string; hash?: string }[] }
        for (const item of page.items) if (item.kind === 'file') item.hash = hashes.get(item.id) ?? ''
        return page
      })
    }
    const blobs = (disk: MemoryDisk) => ({
      read: (path: string) => disk.readBytes(path),
      write: (path: string, bytes: Uint8Array) => disk.writeBytes(path, bytes),
      hash: (bytes: Uint8Array) => Promise.resolve(`h-${new TextDecoder().decode(bytes)}`),
      up: (hash: string, bytes: Uint8Array) => Promise.resolve(void kept.set(hash, bytes)).then(() => true),
      down: (_space: string, id: string) => Promise.resolve(kept.get(hashes.get(id) ?? '') ?? null),
      replace: () => Promise.resolve(null),
    })
    const there = await freshDevice(account, 'there', {}, answers('there'), blobs)
    expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
    await there.engine.pass('sim')
    const made = `${there.space().row.root}/minutes.pdf`
    await there.disk.writeBytes(made, new TextEncoder().encode('%PDF there'))
    await there.engine.created(made, false)
    await there.engine.pass('sim')
    const here = await freshDevice(account, 'here', {}, answers('here'), blobs)
    await here.disk.writeBytes(`${here.space().row.root}/minutes.pdf`, new TextEncoder().encode('%PDF here'))
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    await here.engine.pass('sim')
    const view = await account.view()
    expect(view.entries.map((one) => hashes.get(one.id)).sort()).toContain('h-%PDF here')
    expect(view.entries.map((one) => hashes.get(one.id)).sort()).toContain('h-%PDF there')
    const disk: string[] = []
    for (const path of [...here.disk.files.keys(), ...here.disk.bytes.keys()]) {
      const bytes = await here.disk.readBytes(path)
      if (bytes) disk.push(new TextDecoder().decode(bytes))
    }
    expect(disk).toContain('%PDF here')
    expect(disk).toContain('%PDF there')
    expect(here.engine.core.held.size).toBe(0)
  })
})
describe('a folder made here, deleted and restored before the account folds it into its namesake (#2386)', () => {
  test.each([
    ...[207770002, 207770064, 207770238, 207770322, 207770611].map((seed) => [seed, 'tree'] as const),
    [207770874, 'order'] as const,
  ])('seed %i of the %s keeps what was restored', async (seed, mix) => {
    const report = await simulate({
      ...crowded(seed, mix),
      device: engineDevice,
    })
    expect(report.failures).toEqual([])
  })
})
test('a note restored and moved into one of two folders whose names differ only in case stays when the other goes (lxorb/orden-issues#3110)', async () => {
  const gone: string[] = []
  const report = await simulate({
    seed: 7,
    faults: CALM,
    script: [
      act(2, { t: 'delete', target: 'Ideas.md' }),
      act(2, { t: 'mkdir', folder: null, name: 'work' }),
      act(2, { t: 'restore', id: 'n2' }),
      act(2, { t: 'mkdir', folder: null, name: 'Work' }),
      act(2, { t: 'move', target: 'Ideas.md', folder: 'Work 2' }),
      act(2, { t: 'delete', target: 'work' }),
      pass(2),
      settle,
    ],
    device: engineDevice,
    account: (clock, seeded) => {
      const account = new ReferenceAccount(clock, seeded)
      const handle = account.handle.bind(account)
      account.handle = async (...asked) => {
        const reply = await handle(...asked)
        gone.push(...((await account.view()).gone ?? []))
        return reply
      }
      return account
    },
  })
  expect(report.failures).toEqual([])
  expect(gone).not.toContain('n2')
  expect(report.account.entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md', 'Work 2'])
})
test.each(['before', 'after'])(
  'a folder made while the device hears of its own "work", %s the account answers, is one beside it, though another device has placed that in the order (lxorb/orden-issues#3110)',
  async (when) => {
    let make: (() => Promise<void>) | undefined
    const report = await simulate({
      seed: 7,
      faults: CALM,
      script: [act(2, { t: 'mkdir', folder: null, name: 'work' }), pass(2), settle, pass(2), settle],
      device: (id, ...rest) => {
        const device = engineDevice(id, ...rest)
        if (id === 'd2') make = () => device.act({ t: 'mkdir', folder: null, name: 'Work' })
        return device
      },
      account: (clock, seeded) => {
        const account = new ReferenceAccount(clock, seeded)
        const handle = account.handle.bind(account)
        account.handle = async (device, route, body) => {
          const work = [...account.tree.entries.values()].find((one) => one.name === 'work')
          if (device !== 'd2' || route !== 'feed' || !work || !make) return handle(device, route, body)
          const making = make
          make = undefined
          const place = { op: 'far', t: 'place' as const, id: work.id, pos: 'a1', seen: account.tree.cursor }
          await askedThrough(account, 'd1', 'ops', { ops: [place] })
          if (when === 'before') await making()
          const reply = await handle(device, route, body)
          if (when === 'after') await making()
          return reply
        }
        return account
      },
    })
    expect(make).toBeUndefined()
    expect(report.failures.filter((one) => !one.endsWith('(Work 2) was made by nobody'))).toEqual([])
    expect(report.account.entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md', 'Work 2', 'work'])
  },
)
describe('what was deleted and restored while other devices wrote (lxorb/orden-issues#2029)', () => {
  test.each([
    ...[1039004592, 207956886, 1039004034, 1039004533, 1039004556, 1039002412, 1039019400].map(
      (seed) => [seed, 'tree'] as const,
    ),
    ...[1039004100, 1039004292, 1039006746, 207967621].map((seed) => [seed, 'order'] as const),
  ])('seed %i of the %s keeps every item and every word', async (seed, mix) => {
    const report = await simulate({
      ...crowded(seed, mix),
      device: engineDevice,
    })
    expect(report.failures).toEqual([])
  })
})
describe('an older delete restored after the note came back and was deleted again (lxorb/orden-issues#2083)', () => {
  test('seed 9690043962 of the order keeps every word', async () => {
    const report = await simulate({
      ...crowded(9690043962, 'order'),
      device: engineDevice,
    })
    expect(report.failures).toEqual([])
  })
})
describe('nothing is left on disk that nobody knows (lxorb/orden-issues#2070)', () => {
  test.each([8760888, 9209376])('seed %i of the tree', async (seed) => {
    const report = await simulate({
      ...crowded(seed, 'tree'),
      device: engineDevice,
    })
    expect(report.failures).toEqual([])
  })
})
describe('one note made apart on several devices with the same words (#2433)', () => {
  test.each([2, 3])('is one note on the account and on every device, with %i devices', async (devices) => {
    const script: Step[] = []
    for (let device = 0; device < devices; device += 1) script.push({ t: 'offline', device })
    for (let device = 0; device < devices; device += 1) {
      script.push({
        t: 'act',
        device,
        action: { t: 'create', folder: null, name: 'Same.md', words: 'mk901z the same' },
      })
      script.push({ t: 'act', device, action: { t: 'mkdir', folder: null, name: 'Trip' } })
    }
    for (let device = 0; device < devices; device += 1)
      script.push({ t: 'online', device }, { t: 'pass', device }, settle)
    for (let device = 0; device < devices; device += 1) script.push({ t: 'pass', device }, settle)
    const report = await simulate({
      seed: 11,
      devices,
      faults: CALM,
      script,
      device: engineDevice,
    })
    expect(report.failures).toEqual([])
    expect(report.account.entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md', 'Same.md', 'Trip'])
    expect(textOf(report, 'Same.md')).toBe('mk901z the same')
  })
  test('made apart with other words, it is two notes, and never more than one numbered copy each', async () => {
    const report = await road([
      { t: 'offline', device: 0 },
      { t: 'act', device: 0, action: { t: 'create', folder: null, name: 'Same.md', words: 'mk911z' } },
      { t: 'act', device: 1, action: { t: 'create', folder: null, name: 'Same.md', words: 'mk912z' } },
      { t: 'pass', device: 1 },
      settle,
      { t: 'online', device: 0 },
      { t: 'pass', device: 0 },
      settle,
      { t: 'pass', device: 1 },
      settle,
    ])
    expect(report.failures).toEqual([])
    expect(report.account.entries.map((one) => one.name).sort()).toEqual([
      'Ideas.md',
      'Plan.md',
      'Same 2.md',
      'Same.md',
    ])
  })
})
describe('a web page another member of a shared space made (#2475)', () => {
  async function fed(owns: boolean) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const extra = (seq: number, id: string, name: string, own: boolean) => ({
      id,
      kind: 'url',
      parent: null,
      name,
      deleted: false,
      seq,
      hash: '',
      size: 0,
      by: 'there',
      at: 1,
      ...(own ? { own: true } : {}),
    })
    const answers = (route: string, body: unknown) => {
      if (route !== 'feed') return undefined
      return feedThrough(account, 'here', body).then((reply) => {
        const page = reply as { items: { seq: number }[]; cursor: number; owns?: boolean }
        page.owns = owns
        if ((body as { since: number }).since > 0) return page
        const top = page.items.reduce((high, one) => Math.max(high, one.seq), page.cursor)
        page.items.push(extra(top + 1, 'theirs', 'Bank.url', false), extra(top + 2, 'mine', 'Mine.url', true))
        page.cursor = top + 2
        return page
      })
    }
    const here = await freshDevice(account, 'here', {}, answers)
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    return here
  }
  test('never reaches this device when the account marks its own, and this account’s own does', async () => {
    const here = await fed(true)
    expect(here.space().entries.get('theirs')?.deleted ?? true).toBe(true)
    expect([...here.disk.files.keys()].some((path) => path.endsWith('Bank.url'))).toBe(false)
    expect(here.space().entries.get('mine')?.deleted).toBe(false)
  })
  test('is left as it comes from an account that does not mark its own yet', async () => {
    const here = await fed(false)
    expect(here.space().entries.get('theirs')?.deleted).toBe(false)
  })
})
describe('words whose push the account answers as moved while the text stays the same (#2521)', () => {
  test('reach the account once the race is over', async () => {
    const report = await simulate({
      seed: 7,
      devices: 2,
      faults: CALM,
      plant: 'raced-pushes',
      script: [act(0, { t: 'type', note: PLAN, at: 0.5, words: 'mk811z' })],
      device: engineDevice,
    })
    expect(report.failures).toEqual([])
    expect(markersIn(textOf(report, 'Plan.md'))).toContain('mk811z')
  })
})
describe('its own unsent deletes and coalesced creates, the ways a device once lost words (#2521)', () => {
  ownUnsent((script, faults) =>
    simulate({
      seed: 7,
      devices: 2,
      faults,
      script,
      device: engineDevice,
    }),
  )
  test.each([1039011940, 1039012953, 1039307628, 1039025694])(
    'seed %i loses no words and doubles none',
    async (seed) => {
      const report = await simulate({
        seed,
        device: engineDevice,
      })
      expect(report.failures).toEqual([])
    },
  )
})
function stopsAt(disk: MemoryDisk, point: () => Promise<void>): void {
  const look = disk.look.bind(disk)
  const write = disk.write.bind(disk)
  const keep = disk.keep.bind(disk)
  disk.look = async (path) => {
    await point()
    return look(path)
  }
  disk.write = async (path, text, was) => {
    await point()
    return write(path, text, was)
  }
  disk.keep = async (path, text) => {
    await point()
    return keep(path, text)
  }
}
async function wrongAt(run: (at: number) => Promise<{ acted: boolean; wrong: boolean }>, least = 3): Promise<number[]> {
  const wrong: number[] = []
  let at = 0
  for (let met = await run(at); met.acted; met = await run(at)) {
    if (met.wrong) wrong.push(at)
    at += 1
  }
  expect(at).toBeGreaterThanOrEqual(least)
  return wrong
}
describe('what is done in Orden before the first pass of its space is done (lxorb/orden-issues#2229, #2558)', () => {
  type Ending = 'ends' | 'fails' | 'restarts'
  const ENDINGS: Ending[] = ['ends', 'fails', 'restarts']
  const acts = {
    write: async (here: FreshDevice, root: string) => {
      const path = `${root}/Plan.md`
      await here.disk.typed(path, `${(await here.disk.read(path)) ?? ''}\nmk77z\n`)
      if (!here.space().settling.size) await here.engine.foreign(path)
    },
    'note deleted': (here: FreshDevice) => removes(here, 'Plan.md'),
    'folder deleted': (here: FreshDevice) => removes(here, 'Trips'),
    'note renamed': (here: FreshDevice) => moves(here, 'Plan.md', 'Later.md'),
    'folder renamed': (here: FreshDevice) => moves(here, 'Trips', 'Voyages'),
    'note moved out of the space': (here: FreshDevice) => moves(here, 'Plan.md', '/elsewhere/Later.md'),
    'note renamed, then deleted': async (here: FreshDevice) => {
      await moves(here, 'Plan.md', 'Later.md')
      await removes(here, 'Later.md')
    },
    'note renamed, then typed in': async (here: FreshDevice, root: string) => {
      await moves(here, 'Plan.md', 'Later.md')
      await here.disk.typed(`${root}/Later.md`, 'mk66v typed\n')
      await here.engine.foreign(`${root}/Later.md`)
    },
    'note deleted slowly': async (here: FreshDevice, root: string) => {
      const path = `${root}/Plan.md`
      const release: (() => void)[] = []
      const done: Promise<void>[] = []
      await new Promise<void>((begun) => {
        const slowly = async () => {
          begun()
          await new Promise<void>((resolve) => release.push(resolve))
          await here.disk.remove(path)
        }
        done.push(removes(here, 'Plan.md', slowly))
      })
      return async () => {
        release[0]?.()
        await Promise.allSettled(done)
      }
    },
    'note deleted, then made again': async (here: FreshDevice, root: string) => {
      const path = `${root}/Plan.md`
      await removes(here, 'Plan.md')
      await here.disk.typed(path, 'mk66v made again\n')
      await here.engine.created(path, false, 'mk66v made again\n')
    },
    'note deleted, then put back': async (here: FreshDevice, root: string) => {
      const path = `${root}/Plan.md`
      const words = (await here.disk.read(path)) ?? ''
      await removes(here, 'Plan.md')
      await here.disk.typed(path, words)
      await here.engine.created(path, false, words)
    },
    'note deleted, then another given its name': async (here: FreshDevice) => {
      await removes(here, 'Plan.md')
      await moves(here, 'Ideas.md', 'Plan.md')
    },
    'note that could not be deleted': async (here: FreshDevice) => {
      await removes(here, 'Plan.md', () => Promise.reject(new Error('locked'))).catch(() => undefined)
    },
    'note made, then renamed': async (here: FreshDevice, root: string) => {
      const path = `${root}/New.md`
      await here.disk.typed(path, 'mk66v new\n')
      await here.engine.created(path, false, 'mk66v new\n')
      await moves(here, 'New.md', 'Newer.md')
    },
    'note made under the name of one not here': async (here: FreshDevice, root: string) => {
      const path = `${root}/${here.disk.files.has(`${root}/Ideas.md`) ? 'Fresh' : 'Ideas'}.md`
      await here.disk.typed(path, 'mk66v made here\n')
      await here.engine.created(path, false, 'mk66v made here\n')
    },
    'folder deleted, then made again': async (here: FreshDevice, root: string) => {
      const path = `${root}/Trips`
      await removes(here, 'Trips')
      await here.disk.mkdir(path)
      await here.engine.created(path, true)
      await here.disk.typed(`${path}/Rome.md`, 'again\n')
      await here.engine.created(`${path}/Rome.md`, false, 'again\n')
    },
  }
  async function firstPassMet(act: keyof typeof acts, at: number, ending: Ending, theirs = '') {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    const thereAt = (path: string) => `${there.space().row.root}/${path}`
    expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
    await there.engine.pass('sim')
    const writeThere = async (path: string, words: string) => {
      await there.disk.typed(thereAt(path), `${(await there.disk.read(thereAt(path))) ?? ''}${words}`)
      await there.engine.foreign(thereAt(path))
      await there.engine.pass('sim')
      await there.engine.pass('sim')
    }
    for (const path of ['Trips/Rome.md', 'Trips/Old/Oslo.md']) {
      await there.disk.typed(thereAt(path), `mk12 ${path}\n`)
      await there.engine.created(thereAt(path), false, `mk12 ${path}\n`)
    }
    await writeThere('Plan.md', '\nmk55w there\n')
    const from = thereAt('').length
    const files = Object.fromEntries([...there.disk.files].map(([path, text]) => [path.slice(from), text]))
    files['Own.md'] = 'mk99s only here\n'
    if (act === 'note made under the name of one not here') delete files['Ideas.md']
    if (theirs) await writeThere(theirs, '\nmk88q there\n')
    const state = { points: 0, acted: false, failing: false, over: false }
    let device: FreshDevice | null = null
    const rest: (() => unknown)[] = []
    const point = async () => {
      const here = device
      if (!here || state.over) return
      const held = here.space().settling.size > 0
      if (state.acted && !held) await rest.shift()?.()
      if (state.acted || (held && act !== 'write') || state.points++ !== at) return
      state.acted = true
      const later = await acts[act](here, here.space().row.root)
      if (later) rest.push(() => undefined, later)
      if (ending === 'restarts') here.engine.stop()
      state.failing = ending === 'fails'
    }
    const here = await freshDevice(account, 'here', files, (route, body) =>
      (async () => {
        await point()
        if (state.failing) {
          state.failing = false
          return null
        }
        const reply = await askedThrough(account, 'here', route, body)
        const rows = route === 'feed' ? (reply as { items: { id: string }[] }).items : []
        for (const row of rows) if (row.id === 'n1') Object.assign(row, { hash: sha256(files['Plan.md'] ?? '') })
        return reply
      })(),
    )
    await noneKept(here)
    here.engine.core.addSpace('other', '/elsewhere', 'owner')
    here.engine.core.firstDone('other')
    await here.engine.core.commit()
    device = here
    stopsAt(here.disk, point)
    const root = here.space().row.root
    await point()
    let engine = here.engine
    const space = () => engine.core.spaces.get('sim') ?? here.space()
    const first = () => firstPass(engine.core, space(), null, new Map(), keptOf(here))
    if (!(await first())) {
      if (ending === 'restarts') {
        here.engine = engine = await restarted(here, engine)
      } else {
        engine.core.startOver('sim')
        await engine.core.commit()
      }
      expect(await first()).toBe(true)
    }
    state.over = act === 'write'
    if (state.over) await engine.foreign(`${root}/Plan.md`)
    const told: string[] = []
    engine.on('resurrected', (one) => told.push(one.id))
    let passed = await engine.pass('sim')
    state.over = true
    for (const one of rest) await one()
    const owed = () => !passed?.finished || space().outbox.length > 0 || engine.core.wanted('sim').size > 0
    for (let round = 0; round < 8 && owed(); round += 1) passed = await engine.pass('sim')
    const { entries, texts } = await account.view()
    const own = entries.filter((one) => texts[one.id]?.includes('mk99s'))
    expect(own.map((one) => one.name)).toEqual(['Own.md'])
    const live = new Map(entries.map((one) => [one.id, one]))
    const pathOf = (id: string): string => {
      const one = live.get(id)
      return one?.parent ? `${pathOf(one.parent)}/${one.name}` : (one?.name ?? '')
    }
    const onDisk = [...here.disk.files.keys(), ...here.disk.folders].filter((path) => path.startsWith(`${root}/`))
    const plan = entries.find((one) => one.name === 'Plan.md' || one.name === 'Later.md')
    const rome = there.space().knownAt('Trips/Rome.md')
    return {
      acted: state.acted,
      told,
      paths: entries.map((one) => pathOf(one.id)).sort(),
      onDisk: onDisk.map((path) => path.slice(root.length + 1)).sort(),
      disk: plan ? await here.disk.read(`${root}/${plan.name}`) : null,
      words: (plan && texts[plan.id]) ?? null,
      rome: await here.disk.read(`${root}/Trips/Rome.md`),
      same: [pathOf('n1'), pathOf(rome?.id ?? '')],
    }
  }
  const TRIPS = ['Trips', 'Trips/Old', 'Trips/Old/Oslo.md', 'Trips/Rome.md']
  const VOYAGES = ['Voyages', 'Voyages/Old', 'Voyages/Old/Oslo.md', 'Voyages/Rome.md']
  const ROOT = ['Ideas.md', 'Own.md', 'Plan.md']
  const GONE = { left: ['Ideas.md', 'Own.md', ...TRIPS], same: ['', 'Trips/Rome.md'] }
  const KEPT = { left: [...ROOT, ...TRIPS] }
  const RENAMED = { left: ['Ideas.md', 'Later.md', 'Own.md', ...TRIPS], same: ['Later.md', 'Trips/Rome.md'] }
  const had = `${SEEDED[0]?.text ?? ''}\nmk55w there\n`
  const stays: { act: keyof typeof acts; left: string[]; same?: string[]; words?: string }[] = [
    { act: 'note deleted', ...GONE },
    { act: 'note deleted slowly', ...GONE },
    { act: 'note renamed, then deleted', ...GONE },
    { act: 'note moved out of the space', ...GONE },
    { act: 'note deleted, then made again', ...KEPT, words: 'mk66v made again\n' },
    { act: 'note deleted, then put back', ...KEPT, words: had },
    { act: 'note deleted, then another given its name', left: ['Own.md', 'Plan.md', ...TRIPS], same: GONE.same },
    { act: 'note that could not be deleted', ...KEPT, same: ['Plan.md', 'Trips/Rome.md'], words: had },
    { act: 'note made, then renamed', left: ['Ideas.md', 'Newer.md', 'Own.md', 'Plan.md', ...TRIPS] },
    { act: 'folder deleted', left: ROOT, same: ['Plan.md', ''] },
    { act: 'folder deleted, then made again', left: [...ROOT, 'Trips', 'Trips/Rome.md'] },
    { act: 'note renamed', ...RENAMED, words: had },
    { act: 'note renamed, then typed in', ...RENAMED, words: 'mk66v typed\n' },
    { act: 'folder renamed', left: [...ROOT, ...VOYAGES], same: ['Plan.md', 'Voyages/Rome.md'] },
  ]
  test.each(stays.flatMap((one) => ENDINGS.map((ending) => ({ ...one, ending }))))(
    'a $act stays so here and on the account, wherever that pass is meanwhile, when the pass $ending',
    async ({ act, left, same, words, ending }) => {
      const met = new Set<string>()
      await wrongAt(async (at) => {
        const now = await firstPassMet(act, at, ending)
        const held = words === undefined ? now.words === now.disk : [now.words, now.disk]
        if (now.acted) met.add(JSON.stringify([now.told, now.paths, now.onDisk, same && now.same, held]))
        return { acted: now.acted, wrong: false }
      })
      expect([...met]).toEqual([JSON.stringify([[], left, left, same, words === undefined || [words, words]])])
    },
  )
  test.each(ENDINGS)(
    'a note made under the name of one not here yet is one beside it, wherever that pass is meanwhile, when the pass %s (lxorb/orden-issues#2577)',
    async (ending) => {
      const wrong = await wrongAt(async (at) => {
        const now = await firstPassMet('note made under the name of one not here', at, ending)
        const beside = now.paths.filter((path) => ![...ROOT, ...TRIPS].includes(path))
        const whole = beside.length === 1 && now.paths.includes('Ideas.md')
        return { acted: now.acted, wrong: !whole || now.onDisk.join() !== now.paths.join() }
      })
      expect(wrong).toEqual([])
    },
  )
  test('a note comes back with the account’s words, and the person is told, when the account holds words it did not have', async () => {
    const met = await firstPassMet('note deleted', 0, 'ends', 'Plan.md')
    expect(met.paths).toEqual([...ROOT, ...TRIPS])
    expect(met.disk).toContain('mk88q there')
    expect(met.told).toEqual(['n1'])
  })
  test('a renamed note is one of its own beside the account’s, when the account holds words it did not have', async () => {
    const met = await firstPassMet('note renamed', 0, 'ends', 'Plan.md')
    expect(met.paths).toEqual(['Ideas.md', 'Later.md', 'Own.md', 'Plan.md', ...TRIPS])
    expect(met.onDisk).toEqual(met.paths)
    expect(met.same[0]).toBe('Plan.md')
  })
  test('a folder goes but for the note whose words on the account it did not have', async () => {
    const met = await firstPassMet('folder deleted', 0, 'ends', 'Trips/Rome.md')
    expect(met.paths).toEqual([...ROOT, 'Trips', 'Trips/Rome.md'])
    expect(met.onDisk).toEqual(met.paths)
    expect(met.rome).toContain('mk88q there')
    expect(met.told).toHaveLength(1)
  })
  test.each(['prepare', 'feed', 'feed, unanswered'])(
    'a space let go while its first pass asks the account (%s) is not written again, and sends and fetches nothing',
    async (when) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await freshDevice(account, 'here', { 'Private.md': 'mine alone\n' })
      const { core } = here.engine
      const talk = (core.world as World).account
      const ask = talk.ask.bind(talk)
      talk.ask = async (route, body, space) => {
        if (when.startsWith(route)) {
          core.forgetSpace('sim')
          await core.commit()
          if (when.endsWith('unanswered')) return null
        }
        return ask(route, body, space)
      }
      expect(await core.use(() => firstPass(core, here.space(), null))).toBe(false)
      core.startOver('sim')
      await core.commit()
      expect([here.store.rows('spaces'), here.store.rows('entries')]).toEqual([[], []])
      expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md'])
      expect([...here.disk.files.keys()]).toEqual(['/fresh/here/Private.md'])
    },
  )
  test('a space whose folder is renamed while its first pass asks the account keeps the new folder', async () => {
    const here = await freshDevice(new ReferenceAccount(new Clock(), SEEDED), 'here', {}, () => {
      here.engine.core.rootMoved('sim', '/fresh/new')
      return null
    })
    const { core } = here.engine
    expect(await core.use(() => firstPass(core, here.space(), null))).toBe(false)
    core.startOver('sim')
    await core.commit()
    expect(here.store.rows('spaces').map((one) => one.root)).toEqual(['/fresh/new'])
  })
  test('a folder goes with the attachment in it', async () => {
    const blobs = (disk: MemoryDisk) => ({
      read: (path: string) => disk.readBytes(path),
      write: (path: string, bytes: Uint8Array) => disk.writeBytes(path, bytes),
      hash: (bytes: Uint8Array) => Promise.resolve(`h-${new TextDecoder().decode(bytes)}`),
      hashOf: async (path: string) => `h-${new TextDecoder().decode((await disk.readBytes(path)) ?? undefined)}`,
      up: () => Promise.resolve(true),
      down: () => Promise.resolve(new TextEncoder().encode('PDF')),
      replace: () => Promise.resolve(null),
    })
    const account = new ReferenceAccount(new Clock(), [])
    const there = await freshDevice(account, 'there', {}, undefined, blobs)
    const here = await freshDevice(account, 'here', {}, undefined, blobs)
    for (const { disk, space } of [there, here]) {
      await disk.writeBytes(`${space().row.root}/Trips/t.pdf`, new TextEncoder().encode('PDF'))
    }
    expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
    for (let round = 0; round < 3; round += 1) await there.engine.pass('sim')
    expect((await account.view()).entries).toHaveLength(2)
    await noneKept(here)
    await removes(here, 'Trips')
    expect(await firstPass(here.engine.core, here.space(), null, new Map(), keptOf(here))).toBe(true)
    for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
    expect((await account.view()).entries).toEqual([])
  })
  test('the size a file is known by is the one on this disk, not the one the account tells', async () => {
    const blobs = (disk: MemoryDisk) => ({
      read: (path: string) => disk.readBytes(path),
      write: (path: string, bytes: Uint8Array) => disk.writeBytes(path, bytes),
      hash: (bytes: Uint8Array) => Promise.resolve(`h-${new TextDecoder().decode(bytes)}`),
      up: () => Promise.resolve(true),
      down: () => Promise.resolve(null),
      replace: () => Promise.resolve(null),
    })
    const account = new ReferenceAccount(new Clock(), [])
    const here = await freshDevice(account, 'here', {}, undefined, blobs)
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    const path = `${here.space().row.root}/t.pdf`
    await here.disk.writeBytes(path, new TextEncoder().encode('PDF'))
    await here.engine.created(path, false)
    await here.engine.foreign(path, false, { mtime: 5, size: 3 })
    for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
    const entry = here.space().heldAt('t.pdf')
    expect([entry?.seq, entry?.size, entry?.mtime]).toEqual([expect.any(Number), 3, 5])
  })
  test('made again at its place on the disk before the pass, keeps the new words and is the same here and on the account', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here', Object.fromEntries(SEEDED.map((one) => [one.name, one.text])))
    const path = `${here.space().row.root}/Plan.md`
    await noneKept(here)
    await removes(here, 'Plan.md')
    await here.disk.typed(path, 'mk66v made again\n')
    expect(await firstPass(here.engine.core, here.space(), null, new Map(), keptOf(here))).toBe(true)
    await here.engine.pass('sim')
    for (let round = 0; round < 8 && here.space().outbox.length; round += 1) await here.engine.pass('sim')
    const view = await account.view()
    const plan = view.entries.find((one) => one.name === 'Plan.md')
    expect(view.entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md'])
    expect(plan && view.texts[plan.id]).toBe('mk66v made again\n')
    expect(await here.disk.read(path)).toBe('mk66v made again\n')
  })
  test.each([false, true])(
    'a note deleted after that pass, before its words were pulled, goes only with the words this device had (typed elsewhere: %s)',
    async (typed) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const files = Object.fromEntries(SEEDED.map((one) => [one.name, one.text]))
      const based = new Map(SEEDED.map((one) => [one.id, sha256(one.text)]))
      const here = await freshDevice(account, 'here', files, async (route, body) => {
        const reply = await askedThrough(account, 'here', route, body)
        const rows = route === 'feed' ? (reply as { items: { id: string }[] }).items : []
        for (const row of rows) Object.assign(row, { epochBase: based.get(row.id) })
        return reply
      })
      const there = await freshDevice(account, 'there')
      expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
      await there.engine.pass('sim')
      if (typed) {
        const path = `${there.space().row.root}/Plan.md`
        await there.disk.typed(path, 'mk88q there\n')
        await there.engine.foreign(path)
        for (let round = 0; round < 2; round += 1) await there.engine.pass('sim')
      }
      expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
      expect(here.routes).not.toContain('pull')
      await removes(here, 'Plan.md')
      for (let round = 0; round < 4; round += 1) await here.engine.pass('sim')
      const names = (await account.view()).entries.map((one) => one.name).sort()
      expect(names).toEqual(typed ? ['Ideas.md', 'Plan.md'] : ['Ideas.md'])
      expect(await here.disk.read(`${here.space().row.root}/Plan.md`)).toBe(typed ? 'mk88q there\n' : null)
    },
  )
  test('a folder deleted after that pass, before a note in it was brought down, goes but for that note (lxorb/orden-issues#2584)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
    const files: Record<string, string> = {}
    for (const path of ['Trips/Rome.md', 'Trips/Old/Oslo.md', 'Trips/Two.md']) {
      files[path] = `mk12 ${path}\n`
      await there.disk.typed(`${there.space().row.root}/${path}`, files[path])
      await there.engine.created(`${there.space().row.root}/${path}`, false, files[path])
    }
    for (let round = 0; round < 3; round += 1) await there.engine.pass('sim')
    const { 'Trips/Two.md': two, ...had } = files
    const here = await freshDevice(account, 'here', had)
    const inTrips = () => [...here.disk.files].filter(([path]) => path.includes('/Trips/'))
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await removes(here, 'Trips')
    expect([...here.disk.folders].filter((path) => path.includes('/Trips'))).toEqual([])
    expect(inTrips()).toEqual([])
    for (let round = 0; round < 4; round += 1) await here.engine.pass('sim')
    const names = (await account.view()).entries.map((one) => one.name).sort()
    expect(names).toEqual(['Ideas.md', 'Plan.md', 'Trips', 'Two.md'])
    expect(inTrips()).toEqual([[`${here.space().row.root}/Trips/Two.md`, two]])
  })
  test('that pass writes nothing to the disk: what it owes the disk follows once it is done', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here', { 'Plan.md': 'mk66v only here\n' })
    const at = (path: string) => `${here.space().row.root}/${path}`
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    expect([...here.disk.files]).toEqual([[at('Plan.md'), 'mk66v only here\n']])
    for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
    expect([...here.disk.files].sort()).toEqual([
      [at('Ideas.md'), SEEDED[1]?.text],
      [at('Plan (here).md'), 'mk66v only here\n'],
      [at('Plan.md'), SEEDED[0]?.text],
    ])
  })
  test('a file that leaves the disk just after that pass, by a delete begun before it, is not written again', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here', { 'Plan.md': (SEEDED[0]?.text ?? '').slice(0, 4) })
    const path = `${here.space().row.root}/Plan.md`
    const whole = SEEDED[0]?.text
    await noneKept(here)
    let removing = Promise.resolve()
    const goOn = await new Promise<() => void>((begun) => {
      removing = removes(here, 'Plan.md', async () => {
        await new Promise<void>((resolve) => begun(resolve))
        await here.disk.remove(path)
        await here.engine.pass('sim')
        expect(here.disk.files.has(path)).toBe(false)
      })
    })
    expect(await firstPass(here.engine.core, here.space(), null, new Map(), keptOf(here))).toBe(true)
    goOn()
    await removing
    for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
    expect((await account.view()).texts.n1).toBe(whole)
    expect(here.disk.files.get(path)).toBe(whole)
  })
  test('a note deleted just after that pass keeps the words of the account its file never showed', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const old = (SEEDED[0]?.text ?? '').slice(0, 4)
    const here = await freshDevice(account, 'here', { 'Plan.md': old })
    const path = `${here.space().row.root}/Plan.md`
    await noneKept(here)
    expect(await firstPass(here.engine.core, here.space(), null, new Map([['Plan.md', 'n1']]), keptOf(here))).toBe(true)
    expect(here.disk.files.get(path)).toBe(old)
    await removes(here, 'Plan.md')
    for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
    expect((await account.view()).texts.n1).toBe(SEEDED[0]?.text)
  })
  test.each(ENDINGS)(
    'words written to it meanwhile, at any account or disk call, stay on the disk and reach the account (lxorb/orden-issues#2334), when the pass %s',
    async (ending) => {
      const wrong = await wrongAt(async (at) => {
        const met = await firstPassMet('write', at, ending)
        return { acted: met.acted, wrong: !met.words?.includes('mk77z') || !met.disk?.includes('mk77z') }
      })
      expect(wrong).toEqual([])
    },
  )
})
type Kind = 'file' | 'moved' | 'merge'
async function holdNote(here: FreshDevice, there: FreshDevice, kind: Kind, base: string, mine: string) {
  const path = `${here.space().row.root}/Plan.md`
  const core = here.engine.core
  let against: Parameters<typeof core.hold>[1]
  if (kind === 'file') {
    await here.disk.typed(path, mine)
    against = { t: 'file', base, local: mine }
  } else if (kind === 'moved') {
    await here.disk.typed(path, mine)
    await here.engine.foreign(path)
    const theirs = await noteOf(there.engine, 'n1')
    against = { t: 'moved', update: theirs?.whole() ?? new Uint8Array(), seq: theirs?.seq ?? 0, at: 1000 }
  } else {
    against = { t: 'merge', base, local: mine, from: 'n9' }
  }
  await core.use(async () => {
    const doc = await core.doc('n1')
    if (doc) core.hold(doc, against, null)
    await core.commit()
  })
}
describe('words written to a note while sync writes it (lxorb/orden-issues#2334)', () => {
  async function apart() {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    const here = await freshDevice(account, 'here')
    const path = `${here.space().row.root}/Plan.md`
    for (const one of [there, here]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    const first = (await here.disk.read(path)) ?? ''
    const thereAt = `${there.space().row.root}/Plan.md`
    await there.disk.typed(thereAt, `${first}\nmk11 there\n`)
    await there.engine.foreign(thereAt)
    await there.engine.pass('sim')
    const typed = (mark: string) =>
      here.disk.read(path).then((text) => here.disk.typed(path, `${text ?? ''}\n${mark}\n`))
    const ended = async () => {
      await here.engine.foreign(path)
      for (let round = 0; round < 8; round += 1) await here.engine.pass('sim')
      const disk = (await here.disk.read(path)) ?? ''
      const words = (await account.view()).texts.n1 ?? ''
      return { disk, words, kept: (mark: string) => disk === words && disk.includes(mark) }
    }
    return { here, there, path, first, typed, ended }
  }
  async function foldMet(second: number) {
    const { here, path, typed, ended } = await apart()
    const marks: string[] = []
    const heard: Promise<void>[] = []
    let looks = 0
    let over = false
    const look = here.disk.look.bind(here.disk)
    here.disk.look = async (one) => {
      if (!over && one === path && [1, 1 + second].includes(++looks)) {
        marks.push(`mk${String(looks)}w`)
        await typed(`mk${String(looks)}w`)
        heard.push(here.engine.foreign(path))
      }
      return look(one)
    }
    await here.engine.pass('sim')
    await Promise.all(heard)
    over = true
    const acted = marks.length === 2
    const met = await ended()
    return { acted, wrong: ![...marks, 'mk11 there'].every((mark) => met.kept(mark)) }
  }
  test('at a pull’s projection and at any disk read after it, while folds run side by side, stay on the disk and reach the account with the account’s words', async () => {
    expect(await wrongAt((at) => foldMet(at + 1), 2)).toEqual([])
  })
  type Answer = 'mine' | 'theirs'
  async function answerMet(kind: Kind, answer: Answer, at: number) {
    const { here, there, path, first, typed, ended } = await apart()
    await here.engine.pass('sim')
    await holdNote(here, there, kind, (await here.disk.read(path)) ?? '', `${first}\nmk66l here\n`)
    const state = { points: 0, acted: false }
    stopsAt(here.disk, async () => {
      if (state.acted || state.points++ !== at) return
      state.acted = true
      await typed('mk2w')
    })
    await here.engine.held.answer('n1', answer)
    const acted = state.acted
    state.acted = true
    const met = await ended()
    const chosen = answer === 'mine' ? 'mk66l' : 'mk11 there'
    const left = answer === 'mine' ? 'mk11 there' : 'mk66l'
    return { acted, met, wrong: !met.kept('mk2w') || !met.kept(chosen), chosen, left }
  }
  test.each<[Kind, Answer]>([
    ['file', 'mine'],
    ['file', 'theirs'],
    ['moved', 'mine'],
    ['moved', 'theirs'],
    ['merge', 'mine'],
    ['merge', 'theirs'],
  ])(
    'while a %s hold is answered %s, stay on the disk and reach the account, and the side chosen is what both hold',
    async (kind, answer) => {
      const calm = await answerMet(kind, answer, -1)
      expect(calm.met.kept(calm.chosen)).toBe(true)
      expect(calm.met.disk).not.toContain(calm.left)
      expect(await wrongAt((at) => answerMet(kind, answer, at), 1)).toEqual([])
    },
  )
})
describe('words another program writes to a note right after any look of sync at it (lxorb/orden-issues#2275 step 2)', () => {
  function meddled(disk: MemoryDisk, path: string, at: number, mark: string) {
    const look = disk.look.bind(disk)
    const met = { acted: false, over: false }
    let looks = 0
    disk.look = async (one) => {
      const read = await look(one)
      if (!met.over && one === path && looks++ === at) {
        met.acted = true
        await disk.typed(path, `${(await disk.read(path)) ?? ''}\n${mark}\n`)
      }
      return read
    }
    return met
  }
  async function settled(here: FreshDevice, path: string) {
    await here.engine.foreign(path)
    for (let round = 0; round < 8; round += 1) await here.engine.pass('sim')
  }
  async function overMet(at: number) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    const here = await freshDevice(account, 'here')
    const path = `${here.space().row.root}/Plan.md`
    for (const one of [there, here]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    const thereAt = `${there.space().row.root}/Plan.md`
    await there.disk.typed(thereAt, `${(await there.disk.read(thereAt)) ?? ''}\nmk11 there\n`)
    await there.engine.foreign(thereAt)
    await there.engine.pass('sim')
    const met = meddled(here.disk, path, at, 'mk3 program')
    await here.engine.pass('sim')
    met.over = true
    await settled(here, path)
    const disk = (await here.disk.read(path)) ?? ''
    const words = (await account.view()).texts.n1 ?? ''
    const kept = disk === words && ['mk3 program', 'mk11 there'].every((mark) => disk.includes(mark))
    return { acted: met.acted, wrong: !kept }
  }
  test('over a note sync writes what another device changed, stay on the disk and reach the account beside those words', async () => {
    expect(await wrongAt(overMet, 1)).toEqual([])
  })
  async function restoredMet(at: number, sent: boolean) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here')
    const path = `${here.space().row.root}/Plan.md`
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const first = (await here.disk.read(path)) ?? ''
    await here.engine.removing(path, async () => {
      await here.disk.remove(path)
      return 'Plan.md'
    })
    if (sent) for (let round = 0; round < 4; round += 1) await here.engine.pass('sim')
    await here.disk.typed(path, first)
    const met = meddled(here.disk, path, at, 'mk3 program')
    expect(await here.engine.restored(path, 'Plan.md')).toBe(true)
    met.over = true
    await settled(here, path)
    const disk = (await here.disk.read(path)) ?? ''
    const words = Object.values((await account.view()).texts)
    return { acted: met.acted, wrong: !disk.includes('mk3 program') || !words.includes(disk) }
  }
  test.each([true, false])(
    'to a note put back from Recently deleted, its delete sent: %s, stay on the disk and reach the account (lxorb/orden-issues#2345)',
    async (sent) => {
      expect(await wrongAt((at) => restoredMet(at, sent), 1)).toEqual([])
    },
  )
  async function newMet(at: number) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
    await there.engine.pass('sim')
    const first = (await account.view()).texts.n1 ?? ''
    const here = await freshDevice(account, 'here')
    const path = `${here.space().row.root}/Plan.md`
    const met = meddled(here.disk, path, at, 'mk3 program')
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    met.over = true
    await settled(here, path)
    const disk = [...here.disk.files.values()].join('\n')
    const texts = Object.values((await account.view()).texts).join('\n')
    return { acted: met.acted, wrong: !disk.includes('mk3 program') || !texts.includes(first.trim()) }
  }
  test('where sync saw no file and writes the account’s note, stay on the disk, and the account keeps its note', async () => {
    expect(await wrongAt(newMet, 1)).toEqual([])
  })
  async function handedMet(at: number) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    const here = await freshDevice(account, 'here')
    const inbox = (one: FreshDevice) => `${one.space().row.root}/.Inbox.md`
    for (const one of [there, here]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    for (const [one, words] of [
      [there, '- [ ] milk\n'],
      [here, '- [ ] eggs\n'],
    ] as const) {
      await one.disk.typed(inbox(one), words)
      await one.engine.created(inbox(one), false, words)
    }
    await there.engine.pass('sim')
    const met = meddled(here.disk, inbox(here), at, '- [ ] mk3 program')
    await here.engine.pass('sim')
    met.over = true
    await settled(here, inbox(here))
    const words = [(await here.disk.read(inbox(here))) ?? '', ...Object.values((await account.view()).texts)].join('\n')
    return { acted: met.acted, wrong: !['milk', 'eggs', 'mk3 program'].every((mark) => words.includes(mark)) }
  }
  test('to a note the account folds into its own, are not removed with the file that is handed over', async () => {
    expect((await handedMet(-1)).acted).toBe(false)
    expect(await wrongAt(handedMet, 1)).toEqual([])
  })
})
describe('what another device writes while a hold stands and is answered (lxorb/orden-issues#2349)', () => {
  type Answer = 'mine' | 'theirs' | 'both'
  interface Write {
    at: number
    over: boolean
  }
  async function answerMet(kind: Kind, answer: Answer, writes: readonly Write[]) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    const thereAt = `${there.space().row.root}/Plan.md`
    const writeThere = async (write: (text: string) => string) => {
      await there.disk.typed(thereAt, write((await there.disk.read(thereAt)) ?? ''))
      await there.engine.foreign(thereAt)
      await there.engine.pass('sim')
    }
    let points = -1
    const wrote: { mark: string; over: boolean }[] = []
    const point = async () => {
      if (points < 0) return
      const now = points++
      for (const { over } of writes.filter((one) => one.at === now)) {
        const mark = `mk${String(20 + wrote.length)}t`
        wrote.push({ mark, over })
        await writeThere((text) => (over ? text.replace('- eggs', `- eggs ${mark}`) : `${mark}\n\n${text}`))
      }
    }
    const here = await freshDevice(account, 'here', {}, async (route, body) => {
      await point()
      return askedThrough(account, 'here', route, body)
    })
    const path = `${here.space().row.root}/Plan.md`
    for (const one of [there, here]) {
      expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
      await one.engine.pass('sim')
    }
    const first = (await here.disk.read(path)) ?? ''
    await writeThere((text) => `${text}\nmk11 there\n`)
    await holdNote(here, there, kind, first, first.replace('- eggs', '- eggs mk66l'))
    stopsAt(here.disk, point)
    points = 0
    await here.engine.pass('sim')
    await here.engine.held.answer('n1', answer)
    for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
    points = -1
    for (let round = 0; round < 8; round += 1) {
      await here.engine.pass('sim')
      await there.engine.pass('sim')
    }
    const view = await account.view()
    const words = view.texts.n1 ?? ''
    const asked = here.engine.core.isHeld('n1')
    const settled = asked || (await here.disk.read(path)) === words
    const copied = answer !== 'both' || Object.values(view.texts).some((one) => one.includes('mk66l'))
    const chosen = { mark: answer === 'mine' ? 'mk66l' : 'mk11 there', over: true }
    const kept = [...wrote, chosen].every(
      ({ mark, over }) => words.includes(mark) || (over && (asked || view.versions.some((one) => one.includes(mark)))),
    )
    const same = settled && copied && (await there.disk.read(thereAt)) === words
    return { acted: wrote.length > 0, wrong: !same || !kept }
  }
  const KINDS: readonly Kind[] = ['file', 'moved', 'merge']
  const ANSWERS: readonly Answer[] = ['mine', 'theirs', 'both']
  test.each(KINDS.flatMap((kind) => ANSWERS.map((answer) => [kind, answer] as const)))(
    'at any account or disk call of a %s hold answered %s, stays on both devices and on the account',
    async (kind, answer) => {
      expect(await wrongAt((at) => answerMet(kind, answer, [{ at, over: false }]))).toEqual([])
    },
  )
  test('in any order, over the words chosen or beside them, stays there, or among the versions where the two overlap', async () => {
    const wrong: unknown[] = []
    for (let seed = 1; seed <= 150; seed += 1) {
      const r = new Random(seed)
      const kind = r.pick(KINDS) ?? 'moved'
      const answer = r.pick(ANSWERS) ?? 'mine'
      const writes = Array.from({ length: r.between(1, 4) }, () => ({ at: r.int(14), over: r.chance(0.4) }))
      if ((await answerMet(kind, answer, writes)).wrong) wrong.push([seed, kind, answer, writes])
    }
    expect(wrong).toEqual([])
  })
  test('to a binary file held and answered mine is asked about again, not written over', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const stored = new Map<string, Uint8Array>()
    const blobs = (device: string) => (disk: MemoryDisk) => ({
      read: (path: string) => disk.readBytes(path),
      write: (path: string, bytes: Uint8Array) => disk.writeBytes(path, bytes),
      hash: (bytes: Uint8Array) => Promise.resolve(`h-${new TextDecoder().decode(bytes)}`),
      up: (hash: string, bytes: Uint8Array) => Promise.resolve(Boolean(stored.set(hash, bytes))),
      down: (_space: string, id: string) => Promise.resolve(stored.get(account.fileHashes.get(id) ?? '') ?? null),
      replace: (_space: string, id: string, hash: string, base: string) =>
        Promise.resolve(account.replaced(device, id, hash, base)),
    })
    const there = await freshDevice(account, 'there', {}, () => undefined, blobs('there'))
    const here = await freshDevice(account, 'here', {}, () => undefined, blobs('here'))
    const write = async (one: FreshDevice, bytes: string) => {
      const path = `${one.space().row.root}/minutes.pdf`
      await one.disk.writeBytes(path, new TextEncoder().encode(bytes))
      if (one.space().knownAt('minutes.pdf')) await one.engine.foreign(path)
      else await one.engine.created(path, false)
      await one.engine.pass('sim')
    }
    for (const one of [there, here]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await write(there, 'first')
    await here.engine.pass('sim')
    const id = here.space().knownAt('minutes.pdf')?.id ?? ''
    await write(there, 'theirs')
    await write(here, 'mine')
    expect(here.engine.core.held.get(id)?.against).toMatchObject({ t: 'blob', theirs: 'h-theirs' })
    await write(there, 'later')
    await here.engine.pass('sim')
    await here.engine.held.answer(id, 'mine')
    for (let round = 0; round < 3; round += 1) await here.engine.pass('sim')
    expect(account.fileHashes.get(id)).toBe('h-later')
    expect(here.engine.core.held.get(id)?.against).toMatchObject({ t: 'blob', theirs: 'h-later' })
    await here.engine.held.answer(id, 'mine')
    await here.engine.pass('sim')
    expect(account.fileHashes.get(id)).toBe('h-mine')
  })
})
describe('what a live session brings and an editor types while a hold stands (lxorb/orden-issues#2446)', () => {
  const KINDS: readonly Kind[] = ['file', 'moved', 'merge']
  const ANSWERS = ['mine', 'theirs', 'both'] as const
  const ENDINGS = ['open', 'started again'] as const
  test.each(KINDS.flatMap((kind) => ANSWERS.flatMap((answer) => ENDINGS.map((ending) => [kind, answer, ending]))))(
    'to a %s hold answered %s, %s, stays beside the words chosen, here and on the account',
    async (kind, answer, ending) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const there = await freshDevice(account, 'there')
      const here = await freshDevice(account, 'here')
      const path = `${here.space().row.root}/Plan.md`
      const thereAt = `${there.space().row.root}/Plan.md`
      for (const one of [there, here]) {
        expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
        await one.engine.pass('sim')
      }
      const writeThere = async (write: (text: string) => string) => {
        await there.disk.typed(thereAt, write((await there.disk.read(thereAt)) ?? ''))
        await there.engine.foreign(thereAt)
        await there.engine.pass('sim')
      }
      const first = (await here.disk.read(path)) ?? ''
      await writeThere((text) => `${text}\nmk11 there\n`)
      await holdNote(here, there, kind as Kind, first, first.replace('- eggs', '- eggs mk66l'))
      const open = await here.engine.hold('n1')
      await writeThere((text) => `mk20t\n\n${text}`)
      const session = (await noteOf(there.engine, 'n1'))?.whole() ?? new Uint8Array()
      open?.write((live) => {
        Y.applyUpdateV2(live, session, 'room')
        live.transact(() => live.getText('note').insert(live.getText('note').length, '\nmk21h\n'), 'here')
      })
      await here.engine.letGo('n1')
      const engine = ending === 'open' ? here.engine : await restarted(here, here.engine)
      const doc = await engine.hold('n1')
      await engine.held.answer('n1', answer as 'mine')
      const words = doc?.text() ?? ''
      expect(['mk20t', 'mk21h', 'mk66l'].map((mark) => words.split(mark).length - 1)).toEqual([
        1,
        1,
        answer === 'mine' ? 1 : 0,
      ])
      await here.disk.typed(path, words)
      await engine.foreign(path)
      await engine.letGo('n1')
      for (let round = 0; round < 3; round += 1) await engine.pass('sim')
      expect((await account.view()).texts.n1).toBe(words)
    },
  )
})
const FRESH = '/fresh/here'
const CANVAS = '{\n\t"nodes": [],\n\t"edges": []\n}\n'
test('a file an earlier version left at a hidden name is seen again, once, and none is lost', async () => {
  const account = new ReferenceAccount(new Clock(), [])
  const files = { 'Work/Plan.md': 'plan', 'Trip.md': 'trip' }
  const tooLarge = (disk: MemoryDisk) => ({
    ...bytesOf(disk),
    read: async (path: string, most?: number) =>
      most ? ((await disk.readBytes(path))?.subarray(0, most) ?? null) : null,
  })
  const device = await freshDevice(account, 'here', files, () => undefined, tooLarge)
  const { disk } = device
  expect(await firstPass(device.engine.core, device.space(), null)).toBe(true)
  await device.engine.pass('sim')
  const entry = device.space().knownAt('Work/Plan.md')
  if (!entry) throw new Error('the note has no entry')
  await disk.move(`${FRESH}/Work/Plan.md`, `${FRESH}/Work/${movingName(entry.id)}`)
  device.space().put(entry, { local_path: '' })
  disk.files.set(`${FRESH}/.orden-moving-1abc`, '# Words')
  disk.files.set(`${FRESH}/.orden-moving-2abc`, CANVAS)
  disk.files.set(`${FRESH}/.nib-moving-3abc-Trip.md`, 'another trip')
  disk.bytes.set(`${FRESH}/.orden-moving-4abc`, Uint8Array.of(0x25, 0x50, 0x44, 0x46, 0x2d, 0xff))
  disk.folders.add(`${FRESH}/.orden-moving-5abc`)
  disk.files.set(`${FRESH}/.orden-moving-5abc/.orden-moving-6abc`, 'inside')
  const spaceOf = (one: FreshDevice['engine']) => {
    const space = one.core.spaces.get('sim')
    if (!space) throw new Error('the space is gone')
    return space
  }
  const engine = await restarted(device, device.engine)
  await engine.formerAsides(spaceOf(engine))
  await engine.pass('sim')
  const shown = {
    '(moving 1abc).md': '# Words',
    '(moving 2abc).canvas': CANVAS,
    '(moving 5abc)/(moving 6abc).md': 'inside',
    'Trip 2.md': 'another trip',
    'Trip.md': 'trip',
    'Work/Plan.md': 'plan',
  }
  expect(Object.fromEntries([...disk.files].map(([path, text]) => [path.slice(FRESH.length + 1), text]))).toEqual(shown)
  expect([...disk.bytes.keys()]).toEqual([`${FRESH}/(moving 4abc).pdf`])
  const held = [...(engine.core.spaces.get('sim')?.entries.values() ?? [])].map((one) => one.local_path)
  expect(held).toEqual(expect.arrayContaining(Object.keys(shown)))
  const looks = vi.spyOn(disk, 'holds')
  const again = await restarted(device, engine)
  await again.formerAsides(spaceOf(again))
  expect(looks).not.toHaveBeenCalledWith(FRESH)
})
test('a space whose folder moves while its hidden files are looked for is looked at again where it is now', async () => {
  const device = await freshDevice(new ReferenceAccount(new Clock(), []), 'here', { 'Trip.md': 'trip' })
  const { disk, engine } = device
  const { core } = engine
  expect(await firstPass(core, device.space(), null)).toBe(true)
  const holds = vi.spyOn(disk, 'holds').mockImplementationOnce(() => {
    core.rootMoved(device.space().id, '/moved/here')
    return Promise.resolve([])
  })
  disk.files.set('/moved/here/.orden-moving-1abc-Plan.md', 'plan')
  await engine.formerAsides(device.space())
  expect(disk.files.has('/moved/here/Plan.md')).toBe(false)
  await engine.formerAsides(device.space())
  expect(holds).toHaveBeenCalledWith('/moved/here')
  expect(disk.files.get('/moved/here/Plan.md')).toBe('plan')
})
