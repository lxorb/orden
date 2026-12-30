import { describe, expect, test, vi } from 'vitest'
import * as Y from 'yjs'
import { providePort } from '@orden/contracts'
import { inWords, SharedDoc } from '@orden/editor'
import { TEXT } from '@orden/rooms'
import {
  hash32,
  frame,
  unframe,
  type DocRefusal,
  type Op,
  type PullAnswer,
  type PullRequest,
  type PushRequest,
} from '@orden/sync-core'
import { Clock, ReferenceAccount, SEEDED, type Seeded } from '@orden/sync-core/sim'
import { Across } from '../../workspace/src/across'
import { NoteDoc } from '../../documents/src/api'
import { type Absent, isRoot, judgeRoot, UNTOLD_ROOT } from '../../platform/src/api'
import { Windows } from '../../platform/src/windows'
import { attach, handed, handOf, meetWords } from './binding'
import { inline } from './classify'
import { HERE } from './docs'
import { Engine, relative } from './engine'
import { Refused } from './transport'
import { MemoryDisk } from './memory-disk'
import { MemoryStore } from './memory-store'
import { put, remove, scan, StoreError, type Change } from './store'
import { wroteNow } from './project'
import {
  type Doing,
  doingKey,
  GONE_KEPT,
  keepingOf,
  keepingRow,
  rootKey,
  rootOf,
  rootRow,
  Tracked,
  wantedOf,
  wantedRow,
} from './records'
import { ChangedSince, type World } from './world'
import { tableHeard } from '../../../../test/effects/settle'
import { hearing, overOrHeldUp } from '../test/hearing'
import { noteOf } from '../test/note-of'
import { pageSaves } from '../test/page-saves'
import { firstPass, freshDevice, noteRows, seededStore, spaceRow } from '../test/sim-device'
import { bytesOf, testWorld, through } from '../test/test-world'
import type { SpaceChange } from '../../crate/src/api'

const onDisk = vi.hoisted(() => vi.fn<() => Promise<unknown[]>>(() => Promise.resolve([])))
vi.mock('../../crate/src/api', () => ({
  scanSpace: onDisk,
}))
const told = vi.hoisted(() => vi.fn())
vi.mock('../../notify/src/api', () => ({ notify: told }))
const ROOT = '/device/space'
const SPACE = 'sim'
interface Device {
  store: MemoryStore
  disk: MemoryDisk
  account: ReferenceAccount
  routes: string[]
  online: boolean
  unanswered: Set<string>
  refuses: ((route: string, body: Parameters<typeof frame>[0]) => boolean) | null
  refusal: Refused | null
  there: boolean
  engine: Engine
  launch(): Promise<Engine>
}
function noted(path: string, text: string) {
  const note = new NoteDoc({ kind: 'note', path, name: 'Plan.md', text, dirty: false }, () => undefined)
  if (!inWords(note)) throw new Error('a note holds words')
  return note
}
async function device(
  account = new ReferenceAccount(new Clock(), SEEDED),
  id = 'd0',
  seeded: readonly Seeded[] = SEEDED,
): Promise<Device> {
  const store = await seededStore(id, [
    ...noteRows(SPACE, ROOT, seeded, (note) => hash32(id, note)),
    put('meta', rootRow(SPACE, { rootId: 'disk' })),
  ])
  const disk = new MemoryDisk()
  for (const { name, text } of seeded) disk.files.set(`${ROOT}/${name}`, text)
  const made: Device = {
    store,
    disk,
    account,
    routes: [],
    online: true,
    unanswered: new Set(),
    refuses: null,
    refusal: null,
    there: true,
    engine: null as unknown as Engine,
    async launch() {
      const far = through(account, id)
      const world = testWorld(disk, {
        account: {
          ask: (route, body, space) => {
            if (!made.online || route === 'prepare' || made.unanswered.has(route)) return Promise.resolve(null)
            if (made.refuses?.(route, body)) {
              return Promise.reject(made.refusal ?? new Refused(400, 'not a request'))
            }
            made.routes.push(route)
            return far.ask(route, body, space)
          },
        },
        name: id,
        drives: true,
        rootIdentity: () => Promise.resolve(made.there ? 'disk' : null),
      })
      made.engine = await Engine.start(world, store.open())
      return made.engine
    },
  }
  await made.launch()
  return made
}
const PLAN = 'n1'
async function textOn(account: ReferenceAccount, id: string): Promise<string> {
  return (await account.view()).texts[id] ?? ''
}
describe('a keystroke', () => {
  test('writes nothing: no store write, no file, no request', async () => {
    const one = await device()
    const doc = await one.engine.hold(PLAN)
    const writes = one.store.writes
    const files = new Map(one.disk.files)
    for (let at = 0; at < 50; at++) doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'x'), HERE)
    expect(one.store.writes).toBe(writes)
    expect(one.disk.files).toEqual(files)
    expect(one.routes).toEqual([])
    await pageSaves(one, `${ROOT}/Plan.md`, doc?.text() ?? '')
    expect(one.store.writes).toBeGreaterThan(writes)
  })
})
describe('what a space still wants pulled', () => {
  const metaWritten = (one: Device) => {
    const batches: string[][] = []
    const store = one.engine.core.store
    const write = store.write.bind(store)
    store.write = (changes) => {
      batches.push(
        changes.flatMap((change) =>
          change.table === 'meta' && change.t === 'put' && 'row' in change
            ? [(change.row as { key: string }).key]
            : change.table === 'meta' && change.t === 'delete'
              ? [`-${change.key}`]
              : [],
        ),
      )
      return write(changes)
    }
    return batches
  }
  test('is written by the note that changed, not whole on every commit', async () => {
    const one = await device()
    const batches = metaWritten(one)
    const core = one.engine.core
    const wanted = core.wanted(SPACE)
    for (let at = 0; at < 500; at++) wanted.set(`w${String(at)}`, { docSeq: at, epoch: 1 })
    await core.commit()
    const ours = (batch: string[]) => batch.filter((key) => key.includes('wants:'))
    expect(ours(batches.at(-1) ?? [])).toHaveLength(500)
    const from = batches.length
    for (let at = 0; at < 50; at++) {
      wanted.delete(`w${String(at)}`)
      await core.commit()
    }
    const later = batches.slice(from).map(ours)
    expect(later).toHaveLength(50)
    for (const batch of later) expect(batch).toHaveLength(1)
    one.engine.stop()
    const again = await one.launch()
    const kept = again.core.wanted(SPACE)
    expect(kept.size).toBe(450)
    expect(kept.get('w499')).toEqual({ docSeq: 499, epoch: 1 })
    expect(kept.has('w0')).toBe(false)
  })
  test('what a browser used is written by the note that changed, and an older single row moves over', async () => {
    const one = await device()
    one.engine.stop()
    const older = one.store.open()
    await older.write([
      put('meta', {
        key: `keep:${SPACE}`,
        value: JSON.stringify({ on: true, used: { old: [5, 10] }, going: [] }),
      }),
    ])
    await older.cleanExit(true)
    const again = await one.launch()
    const space = again.core.spaces.get(SPACE)
    if (!space) throw new Error('no space')
    expect(space.keeping.used.get('old')).toEqual({ at: 5, size: 10 })
    expect(space.keeping.on).toBe(true)
    const batches = metaWritten(one)
    for (let at = 0; at < 300; at++) space.keeping.used.set(`u${String(at)}`, { at, size: 1 })
    await again.core.commit()
    const from = batches.length
    for (let at = 0; at < 30; at++) {
      space.keeping.used.delete(`u${String(at)}`)
      await again.core.commit()
    }
    const ours = (batch: string[]) => batch.filter((key) => key.includes('used:'))
    for (const batch of batches.slice(from)) expect(ours(batch)).toHaveLength(1)
    const row = one.store.rows('meta').find((meta) => meta.key === `keep:${SPACE}`)
    expect(String(row?.value)).not.toContain('old')
    again.stop()
    const third = (await one.launch()).core.spaces.get(SPACE)
    expect(third?.keeping.used.size).toBe(271)
    expect(third?.keeping.used.get('old')).toEqual({ at: 5, size: 10 })
    expect(third?.keeping.used.has('u0')).toBe(false)
    expect(third?.keeping.on).toBe(true)
  })
  test('kept in one row by an older version is read, and moved to a row per note', async () => {
    const one = await device()
    one.engine.stop()
    const older = one.store.open()
    await older.write([put('meta', wantedRow(SPACE, new Map([['old', { docSeq: 3, epoch: 2 }]])))])
    await older.cleanExit(true)
    const again = await one.launch()
    expect(again.core.wanted(SPACE).get('old')).toEqual({ docSeq: 3, epoch: 2 })
    await again.core.commit()
    const keys = one.store.rows('meta').map((row) => row.key)
    expect(keys.filter((key) => key.startsWith('want'))).toEqual([`wants:${SPACE}/old`])
    again.stop()
    expect((await one.launch()).core.wanted(SPACE).get('old')).toEqual({ docSeq: 3, epoch: 2 })
  })
})
describe('a clean exit said too early', () => {
  async function typedAfter(say: (engine: Engine) => Promise<void>) {
    const one = await device()
    const doc = await one.engine.hold(PLAN)
    const before = doc?.client
    await say(one.engine)
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'after '), HERE)
    await pageSaves(one, `${ROOT}/Plan.md`, doc?.text() ?? '')
    one.engine.stop()
    const again = await one.launch()
    return { before, after: (await again.hold(PLAN))?.client }
  }
  test('is taken back by the next write: the client turns over after a crash', async () => {
    const { before, after } = await typedAfter((engine) => engine.quit())
    expect(after).not.toBe(before)
  })
  test('a save writes everything down and says no such thing', async () => {
    const one = await device()
    const doc = await one.engine.hold(PLAN)
    const before = doc?.client
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'kept '), HERE)
    await one.engine.flush()
    one.engine.stop()
    const again = await one.launch()
    const read = await again.hold(PLAN)
    expect(read?.text().startsWith('kept We ship')).toBe(true)
    expect(read?.client).not.toBe(before)
  })
  test('a save, then typing, then a crash turns the client over too', async () => {
    const { before, after } = await typedAfter((engine) => engine.flush())
    expect(after).not.toBe(before)
  })
})
describe('a crash', () => {
  test('loses only what was typed since the last pause, and the next launch turns the client over', async () => {
    const one = await device()
    let doc = await one.engine.hold(PLAN)
    const before = doc?.client
    doc?.live?.transact(() => doc?.live?.getText(TEXT).insert(0, 'saved '), HERE)
    one.disk.files.set(`${ROOT}/Plan.md`, doc?.text() ?? '')
    await pageSaves(one, `${ROOT}/Plan.md`, doc?.text() ?? '')
    doc?.live?.transact(() => doc?.live?.getText(TEXT).insert(0, 'lost '), HERE)
    one.engine.stop()
    const again = await one.launch()
    doc = await again.hold(PLAN)
    expect(doc?.text().startsWith('saved We ship')).toBe(true)
    expect(doc?.text()).not.toContain('lost')
    expect(doc?.client).not.toBe(before)
  })
  test('after a clean quit the client id stays, so a state vector stays one entry a device', async () => {
    const one = await device()
    const doc = await one.engine.hold(PLAN)
    const before = doc?.client
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'kept '), HERE)
    await one.engine.quit()
    one.engine.stop()
    const again = await one.launch()
    const reopened = await again.hold(PLAN)
    expect(reopened?.client).toBe(before)
    expect(reopened?.text().startsWith('kept We ship')).toBe(true)
  })
})
describe('a full store (road 7)', () => {
  test('loses no word: what it refused is written with the next write, even the quit’s', async () => {
    const one = await device()
    const doc = await one.engine.hold(PLAN)
    const store = one.engine.core.store
    const write = store.write.bind(store)
    let full = true
    store.write = (changes) => (full ? Promise.reject(new StoreError('disk full')) : write(changes))
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'kept '), HERE)
    one.disk.files.set(`${ROOT}/Plan.md`, doc?.text() ?? '')
    await expect(pageSaves(one, `${ROOT}/Plan.md`, doc?.text() ?? '')).rejects.toThrow('disk full')
    full = false
    await one.engine.quit()
    one.engine.stop()
    const again = await one.launch()
    expect((await again.hold(PLAN))?.text().startsWith('kept We ship')).toBe(true)
  })
})
describe('an open note', () => {
  test('another window\u2019s write reaches it through its document', async () => {
    const one = await device()
    const path = `${ROOT}/Plan.md`
    const before = one.disk.files.get(path) ?? ''
    const note = noted(path, before)
    const part = await attach(one.engine, PLAN, note, () => true)
    const theirs = `${before}\nFROM THE OTHER WINDOW\n`
    one.disk.files.set(path, theirs)
    await one.engine.foreign(path)
    expect(note.text).toBe(theirs)
    expect(note.onDisk).toBe(theirs)
    part?.()
  })
  test('a foreign edit it took in is not merged in again by the note\u2019s next write', async () => {
    const one = await device()
    const path = `${ROOT}/Plan.md`
    const before = one.disk.files.get(path) ?? ''
    const note = noted(path, before)
    const part = await attach(one.engine, PLAN, note, () => true)
    const appended = `${before}\nAPPENDED BY GIT\n`
    one.disk.files.set(path, appended)
    await one.engine.foreign(path)
    expect(note.text).toBe(appended)
    const end = note.text.length
    note.live.edit([{ from: end, to: end, insert: 'typed on\n' }], { userEvent: 'input' })
    const across = new Across(
      {
        documents: [note],
        tell: () => Promise.resolve(),
        follow: () => undefined,
        loadTree: () => Promise.resolve(),
        loadSpaces: () => Promise.resolve(),
        owed: () => undefined,
        draftOf: () => undefined,
        joined: () => null,
        noteSaved: () => undefined,
        look: (at) => {
          const text = one.disk.files.get(at)
          return Promise.resolve(text === undefined ? { kind: 'gone' } : { kind: 'text', text })
        },
        gone: () => Promise.resolve({} as Absent),
        keepVersion: () => Promise.resolve(true),
        pause: () => Promise.resolve(),
      },
      new Windows(() => null),
    )
    await across.writing(note, path, (words) => {
      one.disk.files.set(path, words)
      return Promise.resolve()
    })
    expect(one.disk.files.get(path)?.split('APPENDED BY GIT').length).toBe(2)
    part?.()
  })
  test.each([true, false])('a card over a link joins with the file as it is now (engine told: %s)', async (toldOf) => {
    const { Disk } = await import('../../../../test/disk')
    const { workspace } = await import('../../workspace/src/api')
    const one = await device()
    const path = `${ROOT}/Plan.md`
    const theirs = `${one.disk.files.get(path) ?? ''}\nBY ANOTHER PROGRAM\n`
    const web = new Disk()
    providePort('backend.web', { invoke: (command, args) => web.invoke(command, args) as never })
    web.files.set(path, theirs)
    one.disk.files.set(path, theirs)
    if (toldOf) await one.engine.foreign(path)
    const card = await workspace.glance(path)
    expect(workspace.openNotes.map((open) => open.note)).toEqual([card?.note])
    const part = await attach(one.engine, PLAN, card!.note, () => true)
    expect(card?.note.text).toBe(theirs)
    expect((await noteOf(one.engine, PLAN))?.text()).toBe(theirs)
    part?.()
    card?.release()
  })
  test('the scratchpad, rewritten here in an open card and elsewhere, shows both and asks nothing', async () => {
    const was = 'call Ann about the rent\n'
    const theirs = 'the landlord wants the money by Friday, so ask the bank first and then write to them\n'
    const mine = 'nothing is owed any more, as the whole of it went out with the salary of last month\n'
    const account = new ReferenceAccount(new Clock(), [{ id: 'pad', name: 'Scratchpad.md', text: was }])
    const here = await freshDevice(account, 'here', {}, undefined, undefined, 'pad-1')
    const there = await freshDevice(account, 'there', {}, undefined, undefined, 'pad-1')
    for (const one of [here, there]) {
      await firstPass(one.engine.core, one.space(), null)
      await one.engine.pass('pad-1')
    }
    const far = `${there.space().row.root}/Scratchpad.md`
    await there.disk.typed(far, theirs)
    await there.engine.foreign(far)
    await there.engine.pass('pad-1')
    const path = `${here.space().row.root}/Scratchpad.md`
    const note = noted(path, was)
    note.live.edit([{ from: 0, to: was.length, insert: mine }], { userEvent: 'input.type' })
    await here.engine.pass('pad-1')
    const part = await attach(here.engine, 'pad', note, () => true)
    const both = `${theirs}\n${mine}`
    expect([part?.bound(), note.text, here.engine.held.notes]).toEqual([true, both, []])
    await here.engine.pause()
    part?.()
    for (const one of [here, there, here, there]) await one.engine.pass('pad-1')
    expect([here.disk.files.get(path), there.disk.files.get(far)]).toEqual([both, both])
  })
  test('a note that joins while a save hands it over keeps what is typed after', async () => {
    const one = await device()
    const path = `${ROOT}/Plan.md`
    const before = one.disk.files.get(path) ?? ''
    const note = noted(path, before)
    const type = (insert: string) => {
      const end = note.text.length
      note.live.edit([{ from: end, to: end, insert }], { userEvent: 'input.type' })
    }
    type('abc')
    const reads = vi.spyOn(one.engine, 'foldWritten')
    let read: () => void = () => undefined
    reads.mockImplementationOnce(() => new Promise((done) => (read = done)))
    const handing = handed(one.engine, PLAN, handOf(note, one.engine, PLAN))
    await vi.waitFor(() => expect(reads).toHaveBeenCalledOnce())
    const part = await attach(one.engine, PLAN, note, () => true)
    expect(part?.bound()).toBe(true)
    type('def')
    read()
    expect(await handing).toBe('taken')
    expect(note.text).toBe(`${before}abcdef`)
    expect(one.engine.core.docs.get(PLAN)?.text()).toBe(`${before}abcdef`)
    part?.()
  })
  test('a file whose earlier words are not known never takes the place of the note, it is asked about', async () => {
    const one = await device()
    const path = `${ROOT}/Plan.md`
    const doc = await one.engine.hold(PLAN)
    const ours = doc?.text()
    await one.engine.core.commit()
    await one.engine.core.store.write([remove('written', PLAN)])
    one.engine.core.world.said = () => Promise.resolve(new Set())
    one.disk.files.set(path, 'Other words.\n')
    await one.engine.foreign(path)
    expect(doc?.text()).toBe(ours)
    expect(one.engine.core.isHeld(PLAN)).toBe(true)
  })
  test('words from another device that land between the read and the join stay, here and there', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const path = `${ROOT}/Plan.md`
    const read = here.disk.files.get(path) ?? ''
    const theirs = `${read}From there.\n`
    there.disk.files.set(path, theirs)
    await there.engine.foreign(path)
    await there.engine.pass(SPACE)
    const note = noted(path, read)
    await here.engine.pass(SPACE)
    expect(here.disk.files.get(path)).toBe(theirs)
    const part = await attach(here.engine, PLAN, note, () => true)
    expect(note.text).toBe(theirs)
    await here.engine.pass(SPACE)
    expect(await textOn(account, PLAN)).toBe(theirs)
    part?.()
  })
  test('a window with no engine that read the file before newer words landed takes them, and its typing stays', async () => {
    const one = await device()
    const read = SEEDED[0]?.text ?? ''
    const path = `${ROOT}/Plan.md`
    one.disk.files.set(path, `${read}From there.\n`)
    const doc = await one.engine.hold(PLAN)
    const meets = (mine: string, base: string) =>
      meetWords(one.engine, PLAN, doc!, { words: () => ({ mine, base: { base, asked: null } }) })
    expect(await meets(read, read)).toBe('joined')
    expect(doc?.text()).toBe(`${read}From there.\n`)
    expect(await meets(`Typed. ${read}`, read)).toBe('joined')
    expect(doc?.text()).toBe(`Typed. ${read}From there.\n`)
    const outside = `${read}From there.\nBy another program.\n`
    one.disk.files.set(path, outside)
    expect(await meets(outside, outside)).toBe('joined')
    expect(doc?.text()).toBe(`Typed. ${outside}`)
  })
  test('an outside edit met with typing not yet saved goes in once, however often the file is looked at', async () => {
    const one = await device()
    const read = SEEDED[0]?.text ?? ''
    const path = `${ROOT}/Plan.md`
    const note = noted(path, read)
    const part = await attach(one.engine, PLAN, note, () => true)
    const type = (at: number, insert: string) => note.live.edit([{ from: at, to: at, insert }], { userEvent: 'input' })
    type(0, 'Typed. ')
    one.disk.files.set(path, `${read}one\n`)
    await one.engine.foreign(path)
    expect(note.text).toBe(`Typed. ${read}one\n`)
    type(note.text.length, 'two\n')
    await one.engine.foreign(path)
    expect(note.text).toBe(`Typed. ${read}one\ntwo\n`)
    part?.()
  })
  test('in every order of reading, joining, typing, arriving and an outside write, each side’s words stay, once', async () => {
    const orders = (left: readonly string[], done: readonly string[] = []): string[][] =>
      left.length
        ? left
            .filter((step) => !AFTER[step] || done.includes(AFTER[step]))
            .flatMap((step) =>
              orders(
                left.filter((one) => one !== step),
                [...done, step],
              ),
            )
        : [[...done]]
    const AFTER: Record<string, string> = { type: 'read', join: 'read', told: 'outside' }
    const path = `${ROOT}/Plan.md`
    const seeded = SEEDED[0]?.text ?? ''
    const wrong: string[] = []
    const every = orders(['read', 'type', 'join', 'arrive', 'outside', 'told'])
    expect(every).toHaveLength(120)
    for (const order of every) {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await device(account, 'd0')
      const there = await device(account, 'd1')
      there.disk.files.set(path, `${seeded}ELSEWHERE\n`)
      await there.engine.foreign(path)
      await there.engine.pass(SPACE)
      let note: ReturnType<typeof noted> | null = null
      const steps: Record<string, () => unknown> = {
        read: () => {
          const text = here.disk.files.get(path) ?? ''
          note = noted(path, text)
        },
        type: () => note?.live.edit([{ from: 0, to: 0, insert: 'TYPED\n' }], { userEvent: 'input' }),
        join: () => note && attach(here.engine, PLAN, note, () => true),
        arrive: () => here.engine.pass(SPACE),
        outside: () => {
          here.disk.files.set(path, here.disk.files.get(path)?.replace('- milk\n', '- milk\nOUTSIDE\n') ?? '')
        },
        told: () => here.engine.foreign(path),
      }
      for (const step of order) await steps[step]?.()
      await here.engine.pass(SPACE)
      const shown = (note as NoteDoc | null)?.text ?? ''
      const once = ['TYPED', 'ELSEWHERE', 'OUTSIDE'].every((word) => shown.split(word).length === 2)
      if (!once || (await textOn(account, PLAN)) !== shown) wrong.push(`${order.join(' ')}: ${JSON.stringify(shown)}`)
    }
    expect(wrong).toEqual([])
  })
  test('opens with its file’s words, and the document joins without changing them', async () => {
    const one = await device()
    const note = new SharedDoc(one.disk.files.get(`${ROOT}/Plan.md`) ?? '')
    let changed = 0
    note.onChange = () => (changed += 1)
    const part = await attach(
      one.engine,
      PLAN,
      { live: note, text: note.text.toString(), onDisk: SEEDED[0]!.text },
      () => true,
    )
    expect(part).not.toBeNull()
    expect(changed).toBe(0)
    expect(note.text.toString()).toBe(SEEDED[0]?.text)
    part?.()
  })
  test('words typed before the document arrived go into it as this device’s', async () => {
    const one = await device()
    const note = new SharedDoc(`Typed first. ${SEEDED[0]?.text ?? ''}`)
    await attach(one.engine, PLAN, { live: note, text: note.text.toString(), onDisk: SEEDED[0]!.text }, () => true)
    expect((await noteOf(one.engine, PLAN))?.text()).toBe(note.text.toString())
  })
  test('another device’s words arrive as the edit they are, and nothing typed here moves', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const note = new SharedDoc(SEEDED[0]?.text ?? '')
    const arrived: unknown[] = []
    const arrive = note.arrived.bind(note)
    note.arrived = (changes) => {
      arrived.push(changes)
      arrive(changes)
    }
    await attach(here.engine, PLAN, { live: note, text: note.text.toString(), onDisk: SEEDED[0]!.text }, () => true)
    const doc = await there.engine.hold(PLAN)
    const live = doc?.live
    live?.transact(() => live.getText(TEXT).insert(live.getText(TEXT).length, 'From there.'), HERE)
    await pageSaves(there, `${ROOT}/Plan.md`, doc?.text() ?? '')
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(note.text.toString()).toBe(`${SEEDED[0]?.text ?? ''}From there.`)
    expect(arrived).toEqual([[{ from: SEEDED[0]?.text.length, to: SEEDED[0]?.text.length, insert: 'From there.' }]])
  })
  test('meeting a document that moved too, a small overlap holds the words of both, and the older side is kept as a version', async () => {
    const one = await device()
    one.online = false
    const seeded = SEEDED[0]?.text ?? ''
    const theirs = seeded.replace('Monday', 'Friday')
    const doc = await one.engine.hold(PLAN)
    const live = doc?.live
    live?.transact(() => {
      const text = live.getText(TEXT)
      text.delete(0, text.length)
      text.insert(0, theirs)
    }, HERE)
    await one.engine.letGo(PLAN)
    const mine = seeded.replace('Monday', 'Tuesday')
    const note = new SharedDoc(mine)
    const part = await attach(one.engine, PLAN, { live: note, text: mine, onDisk: seeded }, () => true)
    expect(one.engine.core.isHeld(PLAN)).toBe(false)
    expect(note.text.toString()).toBe(seeded.replace('Monday', 'Tuesday Friday'))
    const kept = (one.engine.core.spaces.get(SPACE)?.outbox ?? []).flatMap(({ record }) =>
      record.t === 'keep' ? [record.keep.text] : [],
    )
    expect(kept).toEqual([theirs])
    part?.()
  })
  test('a version to keep stays queued until the account itself answers it, and is kept here when that is a no', async () => {
    const one = await device()
    one.online = false
    const seeded = SEEDED[0]?.text ?? ''
    const theirs = seeded.replace('Monday', 'Friday')
    const doc = await one.engine.hold(PLAN)
    const live = doc?.live
    live?.transact(() => {
      const text = live.getText(TEXT)
      text.delete(0, text.length)
      text.insert(0, theirs)
    }, HERE)
    await one.engine.letGo(PLAN)
    const mine = seeded.replace('Monday', 'Tuesday')
    const part = await attach(one.engine, PLAN, { live: new SharedDoc(mine), text: mine, onDisk: seeded }, () => true)
    const kept = () =>
      (one.engine.core.spaces.get(SPACE)?.outbox ?? []).flatMap(({ record }) =>
        record.t === 'keep' ? [record.keep.text] : [],
      )
    one.online = true
    one.refuses = (route) => route === 'keep'
    for (const refusal of [new Refused(401, 'sign in first'), new Refused(403, 'request failed (403)', false)]) {
      one.refusal = refusal
      await one.engine.pass(SPACE).catch(() => undefined)
      expect(kept()).toEqual([theirs])
    }
    one.refusal = new Refused(400, 'not a request')
    await one.engine.pass(SPACE).catch(() => undefined)
    expect(kept()).toEqual([])
    expect(one.disk.kept.map(({ text }) => text)).toEqual([theirs])
    part?.()
  })
  test('a version of a note that is gone, refused by the account, stays queued until this device keeps it', async () => {
    const one = await device()
    const space = one.engine.core.spaces.get(SPACE)
    if (!space) throw new Error('no space')
    const queued = () => space.outbox.flatMap(({ record }) => (record.t === 'keep' ? [record.keep.text] : []))
    await one.engine.keepLost(PLAN, { local: true, remote: false }, 'The words that lost.\n', 'The others.\n')
    one.refuses = (route) => route === 'keep'
    one.refusal = new Refused(404, 'no such note')
    await one.engine.removing(`${ROOT}/Plan.md`, () => one.disk.remove(`${ROOT}/Plan.md`))
    const keep = one.disk.keep.bind(one.disk)
    one.disk.keep = () => Promise.resolve(false)
    await one.engine.pass(SPACE)
    expect(queued()).toEqual(['The words that lost.\n'])
    one.disk.keep = keep
    await one.engine.pass(SPACE)
    expect(queued()).toEqual([])
    expect(one.disk.kept).toContainEqual({ path: `${ROOT}/Plan.md`, text: 'The words that lost.\n' })
  })
  test('a version the full account has no room for waits, and the rest of the space still goes', async () => {
    const one = await device()
    one.online = false
    const seeded = SEEDED[0]?.text ?? ''
    const theirs = seeded.replace('Monday', 'Friday')
    const doc = await one.engine.hold(PLAN)
    const live = doc?.live
    live?.transact(() => {
      const text = live.getText(TEXT)
      text.delete(0, text.length)
      text.insert(0, theirs)
    }, HERE)
    await one.engine.letGo(PLAN)
    const mine = seeded.replace('Monday', 'Tuesday')
    const part = await attach(one.engine, PLAN, { live: new SharedDoc(mine), text: mine, onDisk: seeded }, () => true)
    const kept = () =>
      (one.engine.core.spaces.get(SPACE)?.outbox ?? []).flatMap(({ record }) =>
        record.t === 'keep' ? [record.keep.text] : [],
      )
    one.online = true
    one.refuses = (route) => route === 'keep'
    one.refusal = new Refused(507, 'there is no room left on the account')
    const full = await one.engine.pass(SPACE)
    expect(full).toMatchObject({ full: true, finished: true })
    expect(kept()).toEqual([theirs])
    one.refuses = () => false
    const room = await one.engine.pass(SPACE)
    expect(room).toMatchObject({ full: false, finished: true })
    expect(kept()).toEqual([])
    part?.()
  })
})
describe('a key typed while a note and its document are brought together', () => {
  test('goes into the document, so what follows lands in the right place', async () => {
    const one = await device()
    one.online = false
    const seeded = SEEDED[0]?.text ?? ''
    const theirs = seeded.replace('Monday', 'Friday')
    const doc = await one.engine.hold(PLAN)
    const live = doc?.live
    live?.transact(() => {
      const text = live.getText(TEXT)
      text.delete(0, text.length)
      text.insert(0, theirs)
    }, HERE)
    await one.engine.letGo(PLAN)
    const mine = seeded.replace('Monday', 'Tuesday')
    const note = new SharedDoc(mine)
    const keepLost = one.engine.keepLost.bind(one.engine)
    one.engine.keepLost = async (...args) => {
      note.edit([{ from: 0, to: 0, insert: 'X' }])
      await keepLost(...args)
    }
    const part = await attach(
      one.engine,
      PLAN,
      {
        live: note,
        onDisk: seeded,
        get text() {
          return note.text.toString()
        },
      },
      () => true,
    )
    const held = await one.engine.hold(PLAN)
    expect(one.engine.core.isHeld(PLAN)).toBe(false)
    expect(held?.text()).toBe(note.text.toString())
    expect(note.text.toString().startsWith('X')).toBe(true)
    await one.engine.letGo(PLAN)
    part?.()
  })
})
describe('words that reach the document while a note and its document are brought together', () => {
  async function meeting() {
    const one = await device()
    one.online = false
    const seeded = SEEDED[0]?.text ?? ''
    const theirs = seeded.replace('Monday', 'Friday')
    const doc = await one.engine.hold(PLAN)
    const live = doc?.live
    live?.transact(() => {
      const text = live.getText(TEXT)
      text.delete(0, text.length)
      text.insert(0, theirs)
    }, HERE)
    await one.engine.letGo(PLAN)
    const note = new SharedDoc(seeded.replace('Monday', 'Tuesday'))
    const keepLost = one.engine.keepLost.bind(one.engine)
    return { one, note, keepLost }
  }
  const held = (note: SharedDoc) => ({
    live: note,
    onDisk: SEEDED[0]!.text,
    get text() {
      return note.text.toString()
    },
  })
  test('a pull is kept, in the document and in the note', async () => {
    const { one, note, keepLost } = await meeting()
    let arriving = true
    one.engine.keepLost = async (...args) => {
      const doc = one.engine.core.docs.get(PLAN)
      if (arriving) doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'PULLED '))
      arriving = false
      await keepLost(...args)
    }
    const part = await attach(one.engine, PLAN, held(note), () => true)
    const doc = await one.engine.hold(PLAN)
    expect(doc?.text()).toContain('PULLED ')
    expect(note.text.toString()).toBe(doc?.text())
    await one.engine.letGo(PLAN)
    part?.()
  })
  test('a pull and a key both stay, or the two are held apart and nothing is lost', async () => {
    const { one, note, keepLost } = await meeting()
    let arriving = true
    one.engine.keepLost = async (...args) => {
      const doc = one.engine.core.docs.get(PLAN)
      if (arriving) {
        doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'PULLED '))
        note.edit([{ from: note.text.length, to: note.text.length, insert: 'KEY' }])
      }
      arriving = false
      await keepLost(...args)
    }
    const part = await attach(one.engine, PLAN, held(note), () => true)
    const doc = await one.engine.hold(PLAN)
    const both = `${doc?.text() ?? ''}\n${note.text.toString()}`
    expect(both).toContain('PULLED ')
    expect(both).toContain('KEY')
    if (!one.engine.core.isHeld(PLAN)) expect(note.text.toString()).toBe(doc?.text())
    await one.engine.letGo(PLAN)
    part?.()
  })
})
describe('an open note held apart from its document (#543)', () => {
  async function heldApart() {
    const one = await device()
    const doc = await one.engine.hold(PLAN)
    const live = doc?.live
    const theirs = 'Everything here was written again on this device.\n'
    live?.transact(() => {
      const text = live.getText(TEXT)
      text.delete(0, text.length)
      text.insert(0, theirs)
    }, HERE)
    await one.engine.letGo(PLAN)
    const mine = 'A note rewritten in another program, start to end.\n'
    const note = new SharedDoc(mine)
    const held = {
      live: note,
      onDisk: SEEDED[0]!.text,
      get text() {
        return note.text.toString()
      },
    }
    const part = await attach(one.engine, PLAN, held, () => true)
    return { one, note, part, theirs, mine }
  }
  test('is not joined while it is held, so typing goes into the note alone', async () => {
    const { one, note, part, theirs, mine } = await heldApart()
    expect(one.engine.core.isHeld(PLAN)).toBe(true)
    note.edit([{ from: mine.length, to: mine.length, insert: '!' }])
    expect((await noteOf(one.engine, PLAN))?.text()).toBe(theirs)
    expect(note.text.toString()).toBe(`${mine}!`)
    part?.()
  })
  test('answered Keep mine, the document takes the note, typing since and all, and they are one', async () => {
    const { one, note, part, mine } = await heldApart()
    note.edit([{ from: mine.length, to: mine.length, insert: 'Typed while asked.' }])
    await one.engine.held.answer(PLAN, 'mine')
    const doc = await noteOf(one.engine, PLAN)
    expect(doc?.text()).toBe(`${mine}Typed while asked.`)
    note.edit([{ from: 0, to: 0, insert: '> ' }])
    expect(doc?.text()).toBe(`> ${mine}Typed while asked.`)
    part?.()
  })
  test('answered Keep theirs, the note takes the document, and they are one', async () => {
    const { one, note, part, theirs } = await heldApart()
    await one.engine.held.answer(PLAN, 'theirs')
    expect(note.text.toString()).toBe(theirs)
    note.edit([{ from: theirs.length, to: theirs.length, insert: 'After.' }])
    expect((await noteOf(one.engine, PLAN))?.text()).toBe(`${theirs}After.`)
    part?.()
  })
})
describe('a meeting classified off this thread', () => {
  test('words typed while it was out are classified again, and nothing is said twice', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const type = async (one: Device, words: string, at: 'start' | 'end') => {
      const live = (await one.engine.hold(PLAN))?.live
      live?.transact(() => {
        const text = live.getText(TEXT)
        text.insert(at === 'start' ? 0 : text.length, words)
      }, HERE)
      await pageSaves(one, `${ROOT}/Plan.md`, live?.getText(TEXT).toJSON() ?? '')
    }
    await type(there, ' From there.', 'end')
    await there.engine.pass(SPACE)
    await type(here, 'From here. ', 'start')
    let asked = 0
    here.engine.core.world.classify = async (one) => {
      asked += 1
      const live = here.engine.core.docs.get(PLAN)?.live
      live?.transact(() => live.getText(TEXT).insert(0, 'Meanwhile. '), HERE)
      return await inline(one)
    }
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(asked).toBeGreaterThan(0)
    const text = (await noteOf(here.engine, PLAN))?.text() ?? ''
    expect(text).toBe(`Meanwhile. From here. ${SEEDED[0]?.text ?? ''} From there.`)
    expect(await textOn(account, PLAN)).toBe(text)
  })
})
describe('a held note', () => {
  test('is never pushed and never takes the account’s words in, until it is answered', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const rewrite = async (one: Device, words: string) => {
      const doc = await one.engine.hold(PLAN)
      doc?.live?.transact(() => {
        doc.live?.getText(TEXT).delete(0, 36)
        doc.live?.getText(TEXT).insert(0, words)
      }, HERE)
      await pageSaves(one, `${ROOT}/Plan.md`, doc?.text() ?? '')
    }
    await rewrite(there, 'The release goes out on Friday morning whatever the review says ')
    await there.engine.pass(SPACE)
    await rewrite(here, 'Let us hold the whole release until every reviewer has signed off ')
    await here.engine.pass(SPACE)
    expect(here.engine.core.isHeld(PLAN)).toBe(true)
    expect(here.engine.held.notes.map((one) => one.name)).toEqual(['Plan'])
    const mine = (await noteOf(here.engine, PLAN))?.text()
    here.routes.length = 0
    await there.engine.foreign(`${ROOT}/Plan.md`)
    await here.engine.pass(SPACE)
    expect(here.routes).not.toContain('push')
    expect((await noteOf(here.engine, PLAN))?.text()).toBe(mine)
    expect(await textOn(account, PLAN)).toContain('Friday')
    await here.engine.held.answer(PLAN, 'mine')
    await here.engine.pass(SPACE)
    expect(await textOn(account, PLAN)).toContain('Let us hold the whole release')
  })
  test('kept both when its name has no ending, the copy is a note too (lxorb/orden-issues#2043)', async () => {
    const seeded = SEEDED.map((one) => (one.id === PLAN ? { ...one, name: 'Plan' } : one))
    const account = new ReferenceAccount(new Clock(), seeded)
    const here = await device(account, 'd0', seeded)
    const there = await device(account, 'd1', seeded)
    const rewrite = async (one: Device, words: string) => {
      const doc = await one.engine.hold(PLAN)
      doc?.live?.transact(() => {
        doc.live?.getText(TEXT).delete(0, 36)
        doc.live?.getText(TEXT).insert(0, words)
      }, HERE)
      await pageSaves(one, `${ROOT}/Plan`, doc?.text() ?? '')
    }
    await rewrite(there, 'The release goes out on Friday morning whatever the review says ')
    await there.engine.pass(SPACE)
    await rewrite(here, 'Let us hold the whole release until every reviewer has signed off ')
    await here.engine.pass(SPACE)
    const carried: [string, string, boolean][] = []
    const carries = (from: string, to: string) => void carried.push([from, to, here.disk.files.has(to)])
    Object.assign(here.engine.core.world, { carries } satisfies Partial<World>)
    await here.engine.held.answer(PLAN, 'both')
    expect(carried).toEqual([[`${ROOT}/Plan`, `${ROOT}/Plan (d0)`, false]])
    await here.engine.pass(SPACE)
    const { entries, texts } = await account.view()
    const copy = entries.find((one) => one.name === 'Plan (d0)')
    expect(copy?.kind).toBe('note')
    expect(texts[copy?.id ?? '']).toContain('Let us hold the whole release')
  })
  test('kept both beside a file of the copy’s name the account does not know, the copy takes the next name and leaves that file be (lxorb/orden-issues#2268)', async () => {
    const seeded = SEEDED.map((one) => (one.id === PLAN ? { ...one, name: 'Plan' } : one))
    const account = new ReferenceAccount(new Clock(), seeded)
    const here = await device(account, 'd0', seeded)
    const there = await device(account, 'd1', seeded)
    const rewrite = async (one: Device, words: string) => {
      const doc = await one.engine.hold(PLAN)
      doc?.live?.transact(() => {
        doc.live?.getText(TEXT).delete(0, 36)
        doc.live?.getText(TEXT).insert(0, words)
      }, HERE)
      await pageSaves(one, `${ROOT}/Plan`, doc?.text() ?? '')
    }
    await rewrite(there, 'The release goes out on Friday morning whatever the review says ')
    await there.engine.pass(SPACE)
    await rewrite(here, 'Let us hold the whole release until every reviewer has signed off ')
    await here.engine.pass(SPACE)
    await here.disk.typed(`${ROOT}/Plan (d0)`, 'not the account’s\n')
    expect(await here.engine.held.answer(PLAN, 'both')).toBe(`${ROOT}/Plan (d0) 2`)
    expect(await here.disk.read(`${ROOT}/Plan (d0)`)).toBe('not the account’s\n')
    expect(await here.disk.read(`${ROOT}/Plan (d0) 2`)).toContain('Let us hold the whole release')
  })
  test('kept both when the copy’s name is taken between the look and the write, the copy takes the next name and leaves that file be', async () => {
    const seeded = SEEDED.map((one) => (one.id === PLAN ? { ...one, name: 'Plan' } : one))
    const account = new ReferenceAccount(new Clock(), seeded)
    const here = await device(account, 'd0', seeded)
    const there = await device(account, 'd1', seeded)
    const rewrite = async (one: Device, words: string) => {
      const doc = await one.engine.hold(PLAN)
      doc?.live?.transact(() => {
        doc.live?.getText(TEXT).delete(0, 36)
        doc.live?.getText(TEXT).insert(0, words)
      }, HERE)
      await pageSaves(one, `${ROOT}/Plan`, doc?.text() ?? '')
    }
    await rewrite(there, 'The release goes out on Friday morning whatever the review says ')
    await there.engine.pass(SPACE)
    await rewrite(here, 'Let us hold the whole release until every reviewer has signed off ')
    await here.engine.pass(SPACE)
    const { disk } = here
    const write = disk.write.bind(disk)
    disk.write = async (path, text, was) => {
      if (path === `${ROOT}/Plan (d0)`) await here.disk.typed(path, 'made meanwhile\n')
      return write(path, text, was)
    }
    expect(await here.engine.held.answer(PLAN, 'both')).toBe(`${ROOT}/Plan (d0) 2`)
    expect(await here.disk.read(`${ROOT}/Plan (d0)`)).toBe('made meanwhile\n')
    expect(await here.disk.read(`${ROOT}/Plan (d0) 2`)).toContain('Let us hold the whole release')
  })
  test.each(['note', 'file'])(
    'kept both, the copy of a %s is one entry also when the watcher hears of it at once (lxorb/orden-issues#2885)',
    async (kind) => {
      const note = kind === 'note'
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await device(account, 'd0')
      Object.assign(here.engine.core.world, { blobs: bytesOf(here.disk) })
      const { disk, engine } = here
      const copied = `${ROOT}/${note ? 'Plan (d0).md' : 'Pic (d0).png'}`
      let id = PLAN
      if (note) {
        const there = await device(account, 'd1')
        const words = [
          'The release goes out on Friday morning whatever the review says ',
          'Let us hold the whole release until every reviewer has signed off ',
        ]
        for (const one of [there, here]) {
          const doc = await one.engine.hold(PLAN)
          doc?.live?.transact(() => {
            doc.live?.getText(TEXT).delete(0, 36)
            doc.live?.getText(TEXT).insert(0, words.shift() ?? '')
          }, HERE)
          await pageSaves(one, `${ROOT}/Plan.md`, doc?.text() ?? '')
          await one.engine.pass(SPACE)
        }
      } else {
        disk.bytes.set(`${ROOT}/Pic.png`, new Uint8Array([65, 66]))
        id = (await engine.created(`${ROOT}/Pic.png`, false)) ?? ''
        engine.core.holdBlob(id, { t: 'blob', mine: '', theirs: '', at: 1 })
      }
      const known = new Set(engine.core.spaces.get(SPACE)?.entries.keys())
      let heard: Promise<void> | undefined
      let arrives: Promise<void> | undefined
      const [write, move, look] = [disk.write.bind(disk), disk.move.bind(disk), disk.look.bind(disk)]
      disk.look = async (path) => {
        if (path === `${ROOT}/Plan.md`) await arrives
        return look(path)
      }
      const hears = (path: string) => {
        if (path === copied) arrives = overOrHeldUp(engine, () => (heard = engine.foreign(path)))
      }
      disk.write = (path, ...how) => write(path, ...how).finally(() => hears(path))
      disk.move = (from, to) => move(from, to).then(() => hears(to))
      expect(await engine.held.answer(id, 'both')).toBe(copied)
      expect(heard).toBeDefined()
      await heard
      const made = [...(engine.core.spaces.get(SPACE)?.entries.values() ?? [])].filter((one) => !known.has(one.id))
      expect(made.map((one) => [one.kind, `${ROOT}/${one.local_path}`])).toEqual([[kind, copied]])
    },
  )
})
describe('a push the account refuses', () => {
  async function refusing(why: DocRefusal) {
    const one = await device()
    const world = one.engine.core.world as World
    const ask = world.account.ask.bind(world.account)
    let clock = 1000
    const said = { why: why as DocRefusal | null }
    world.now = () => clock
    world.account.ask = async (route, body, space) => {
      if (route !== 'push' || !said.why || !one.online) return await ask(route, body, space)
      one.routes.push(route)
      const docs = (body as PushRequest).docs.map((doc) => ({ id: doc.id, refused: said.why }))
      return { docs }
    }
    const doc = await one.engine.hold(PLAN)
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'kept '), HERE)
    await pageSaves(one, `${ROOT}/Plan.md`, doc?.text() ?? '')
    const pushes = () => one.routes.filter((route) => route === 'push').length
    const told: string[] = []
    one.engine.on('said', (event) => told.push(event.words))
    return {
      one,
      said,
      pushes,
      told,
      later: (ms: number) => (clock += ms),
    }
  }
  test('is asked again after its wait though the clock was set back a day', async () => {
    const { one, said, later } = await refusing('large')
    await one.engine.pass(SPACE)
    said.why = null
    later(-86_400_000)
    await one.engine.pass(SPACE)
    expect(one.engine.core.hasPending(PLAN)).toBe(false)
  })
  test('waits longer each time instead of asking every pass, and says so once', async () => {
    const { one, pushes, told, later } = await refusing('large')
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(1)
    expect(one.engine.waiting(SPACE)).toBe(false)
    expect(told).toEqual(['Plan is too large to sync'])
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(1)
    later(2_001)
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(2)
    later(2_001)
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(2)
    later(6_000)
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(3)
    expect(told).toHaveLength(1)
    expect((await noteOf(one.engine, PLAN))?.text().startsWith('kept ')).toBe(true)
  })
  test('in a space this device may only read puts the edit in Recently deleted, and takes the owner’s words again (#2249)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const reader = await device(account, 'd0')
    const owner = await device(account, 'd1')
    const world = reader.engine.core.world as World
    const ask = world.account.ask.bind(world.account)
    world.account.ask = async (route, body, space) => {
      if (route !== 'push') return await ask(route, body, space)
      return { docs: (body as PushRequest).docs.map((doc) => ({ id: doc.id, refused: 'role' })) }
    }
    const file = `${ROOT}/Plan.md`
    reader.disk.files.set(file, 'Changed in another editor.\n')
    await reader.engine.foreign(file)
    await reader.engine.pass(SPACE)
    expect(reader.disk.trashed).toEqual([{ path: file, text: 'Changed in another editor.\n' }])
    expect(reader.engine.core.hasPending(PLAN)).toBe(false)
    const doc = await owner.engine.hold(PLAN)
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'From the owner. '), HERE)
    await pageSaves(owner, `${ROOT}/Plan.md`, doc?.text() ?? '')
    await owner.engine.pass(SPACE)
    await reader.engine.pass(SPACE)
    expect(reader.disk.files.get(file)).toBe(await textOn(account, PLAN))
    expect(reader.disk.files.get(file)?.startsWith('From the owner. ')).toBe(true)
  })
  test('lowered to reading while offline with an edit, puts the edit in Recently deleted, says where, and keeps the owner’s words (#2249)', async () => {
    const { one, pushes, told } = await refusing('role')
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(1)
    expect(one.disk.trashed.map((one) => one.path)).toEqual([`${ROOT}/Plan.md`])
    expect(one.disk.trashed[0]?.text.startsWith('kept ')).toBe(true)
    expect(one.disk.files.get(`${ROOT}/Plan.md`)).toBe(await textOn(one.account, PLAN))
    expect(told).toEqual(['You can only read this space, so your change to Plan went to Recently deleted'])
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(1)
    expect(one.engine.waiting(SPACE)).toBe(false)
  })
  test('lowered to reading while offline with a note open, sets the edit aside before its room is entered (lxorb/orden-issues#2740)', async () => {
    const { one, told } = await refusing('role')
    const room = Y.encodeStateAsUpdateV2(new Y.Doc())
    expect(await one.engine.meet(PLAN, room, true)).toBe('hold')
    expect(one.disk.trashed[0]?.text.startsWith('kept ')).toBe(true)
    expect(one.disk.files.get(`${ROOT}/Plan.md`)).toBe(await textOn(one.account, PLAN))
    expect(told).toHaveLength(1)
    expect(await one.engine.meet(PLAN, room, true)).toBe('go')
  })
  test('lowered to reading before the room said it kept the words it took, sets nothing aside', async () => {
    const { one } = await refusing('role')
    const doc = one.engine.core.docs.get(PLAN)
    doc?.flush()
    await one.engine.meet(PLAN, doc?.whole() ?? new Uint8Array(), true)
    expect(one.disk.trashed).toEqual([])
  })
  test('lowered to reading with an edit, words another program saves as it goes to Recently deleted stay in the file', async () => {
    const { one } = await refusing('role')
    const file = `${ROOT}/Plan.md`
    const remove = one.disk.remove.bind(one.disk)
    one.disk.remove = async (path, was) => {
      one.disk.remove = remove
      await one.disk.typed(path, 'Saved elsewhere.\n')
      await remove(path, was)
    }
    await one.engine.pass(SPACE)
    expect(one.disk.trashed).toEqual([])
    expect(one.disk.files.get(file)).toContain('Saved elsewhere.')
  })
  test('lowered to reading with an edit, a file that does not read as words goes to Recently deleted as it is, and the edit is kept as a version', async () => {
    const { one } = await refusing('role')
    const file = `${ROOT}/Plan.md`
    const latin = new Uint8Array([0x6b, 0x65, 0x70, 0x74, 0x20, 0xe9, 0x0a])
    one.disk.files.delete(file)
    one.disk.bytes.set(file, latin)
    await one.engine.pass(SPACE)
    expect(one.disk.trashed.map((gone) => gone.bytes)).toEqual([latin])
    expect(one.disk.kept.map((kept) => kept.text.startsWith('kept '))).toEqual([true])
    expect(one.disk.files.get(file)).toBe(await textOn(one.account, PLAN))
  })
  test('lowered to reading with an edit no version can be kept of, leaves the edit and the file as they are until one can', async () => {
    const { one, later } = await refusing('role')
    const file = `${ROOT}/Plan.md`
    const latin = new Uint8Array([0x6b, 0x65, 0x70, 0x74, 0x20, 0xe9, 0x0a])
    one.disk.files.delete(file)
    one.disk.bytes.set(file, latin)
    const keep = one.disk.keep.bind(one.disk)
    one.disk.keep = () => Promise.resolve(false)
    await one.engine.pass(SPACE)
    expect((await noteOf(one.engine, PLAN))?.text().startsWith('kept ')).toBe(true)
    expect(one.disk.bytes.get(file)).toEqual(latin)
    one.disk.keep = keep
    later(2_001)
    await one.engine.pass(SPACE)
    expect(one.disk.kept.map((kept) => kept.text.startsWith('kept '))).toEqual([true])
    expect(one.disk.files.get(file)).toBe(await textOn(one.account, PLAN))
  })
  test('a note made without the right waits, and goes up by itself once the right is back (lxorb/orden-issues#2772)', async () => {
    const { one, said, told } = await refusing('role')
    said.why = null
    const { account } = one.engine.core.world as World
    const ask = account.ask.bind(account)
    let asked = 0
    account.ask = async (route, body, space) => {
      if (route !== 'ops') return await ask(route, body, space)
      asked += 1
      return { results: (body as { ops: { op: string }[] }).ops.map(({ op }) => ({ op, refused: 'role' })), cursor: 0 }
    }
    const file = `${ROOT}/Made.md`
    await one.disk.typed(file, 'Made without the right.\n')
    await one.engine.created(file, false, 'Made without the right.\n')
    await one.engine.pass(SPACE)
    const space = one.engine.core.spaces.get(SPACE)
    space?.says({ role: 'read' })
    await one.engine.pass(SPACE)
    expect(asked).toBe(1)
    expect(told).toEqual(['You can only read this space, so Made stays on this device'])
    expect(one.engine.waiting(SPACE)).toBe(false)
    account.ask = ask
    space?.says({ role: 'write' })
    expect(one.engine.waiting(SPACE)).toBe(true)
    await one.engine.pass(SPACE)
    expect(await textOn(one.account, one.engine.entryAt(file)?.id ?? '')).toBe('Made without the right.\n')
  })
  test('goes up once the account takes it, and the wait is over', async () => {
    const { one, said, pushes, later } = await refusing('large')
    await one.engine.pass(SPACE)
    said.why = null
    later(2_001)
    await one.engine.pass(SPACE)
    expect(pushes()).toBe(2)
    expect(await textOn(one.account, PLAN)).toContain('kept We ship')
    expect(one.engine.waiting(SPACE)).toBe(false)
  })
})
describe('an outbox folded while offline', () => {
  test('a note iCloud took off this Mac is no delete, by the watcher or a scan', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account)
    await here.disk.remove(`${ROOT}/Plan.md`)
    await here.disk.typed(`${ROOT}/.Plan.md.icloud`, 'bplist')
    await here.engine.removed(`${ROOT}/Plan.md`)
    await here.engine.pass(SPACE)
    const names = (await account.view()).entries.map((entry) => entry.name)
    expect(names).toContain('Plan.md')
    expect(here.store.rows('outbox')).toEqual([])
    await here.disk.remove(`${ROOT}/.Plan.md.icloud`)
    await here.engine.removed(`${ROOT}/Plan.md`)
    await here.engine.pass(SPACE)
    expect((await account.view()).entries.map((entry) => entry.name)).toEqual(['Ideas.md'])
  })
  test('a note moved into a folder made and deleted here is deleted on the account too', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account)
    here.online = false
    await here.disk.mkdir(`${ROOT}/Tmp`)
    await here.engine.created(`${ROOT}/Tmp`, true)
    await here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Tmp/Plan.md`)
    await here.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Tmp/Plan.md`)
    await here.disk.remove(`${ROOT}/Tmp`)
    await here.engine.removed(`${ROOT}/Tmp`)
    here.online = true
    await here.engine.pass(SPACE)
    const names = (await account.view()).entries.map((entry) => entry.name)
    expect(names).toEqual(['Ideas.md'])
    expect(here.engine.waiting(SPACE)).toBe(false)
    expect(here.store.rows('outbox')).toEqual([])
  })
  test('a folder and a note made and deleted here before they went up go once no undo can bring them back', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account)
    here.online = false
    const space = here.engine.core.spaces.get(SPACE)
    if (!space) throw new Error('no space')
    await here.disk.mkdir(`${ROOT}/Tmp`)
    await here.engine.created(`${ROOT}/Tmp`, true)
    await here.disk.typed(`${ROOT}/Tmp/Draft.md`, 'draft')
    await here.engine.created(`${ROOT}/Tmp/Draft.md`, false)
    const early = [space.knownAt('Tmp')?.id, space.knownAt('Tmp/Draft.md')?.id]
    await here.disk.remove(`${ROOT}/Tmp`)
    await here.engine.removed(`${ROOT}/Tmp`)
    here.online = true
    await here.engine.pass(SPACE)
    const ids = () => here.store.rows('entries').map((entry) => entry.id)
    expect(ids()).toEqual(expect.arrayContaining(early))
    here.online = false
    for (let at = 0; at < GONE_KEPT; at++) {
      await here.disk.typed(`${ROOT}/N${String(at)}.md`, 'n')
      await here.engine.created(`${ROOT}/N${String(at)}.md`, false)
      await here.disk.remove(`${ROOT}/N${String(at)}.md`)
      await here.engine.removed(`${ROOT}/N${String(at)}.md`)
    }
    here.online = true
    await here.engine.pass(SPACE)
    for (const id of early) expect(ids()).not.toContain(id)
    expect(ids()).toHaveLength(SEEDED.length + GONE_KEPT)
    expect(here.store.rows('outbox')).toEqual([])
    here.engine.stop()
    const again = await here.launch()
    expect(again.core.spaces.get(SPACE)?.entries.size).toBe(SEEDED.length + GONE_KEPT)
  })
  test('a note made in a new folder in the same millisecond keeps its folder across a relaunch', async () => {
    let drawn = 0
    const random = vi.spyOn(Math, 'random').mockImplementation(() => (drawn += 1) * 1e-6)
    try {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await device(account)
      here.online = false
      await here.disk.typed(`${ROOT}/New/Idea.md`, 'hello')
      await here.engine.created(`${ROOT}/New/Idea.md`, false, 'hello')
      await here.engine.quit()
      here.engine.stop()
      await here.launch()
      here.online = true
      await here.engine.pass(SPACE)
      await here.engine.pass(SPACE)
      const entries = (await account.view()).entries
      const folder = entries.find((entry) => entry.name === 'New')
      const note = entries.find((entry) => entry.name === 'Idea.md')
      expect(folder).toBeDefined()
      expect(note?.parent).toBe(folder?.id)
      expect(here.disk.files.has(`${ROOT}/New/Idea.md`)).toBe(true)
      expect(here.disk.files.has(`${ROOT}/Idea.md`)).toBe(false)
    } finally {
      random.mockRestore()
    }
  })
})
describe('a folder deleted here', () => {
  test('leaves a note in it whose words this device never pulled, and the folder with it (#435)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd0')
    const here = await device(account, 'd1')
    await there.disk.mkdir(`${ROOT}/Work`)
    await there.engine.created(`${ROOT}/Work`, true)
    await there.disk.typed(`${ROOT}/Work/Notes.md`, 'eggs mk7z')
    const note = await there.engine.created(`${ROOT}/Work/Notes.md`, false, 'eggs mk7z')
    await there.engine.pass(SPACE)
    expect(note).not.toBeNull()
    expect(await textOn(account, note ?? '')).toBe('eggs mk7z')
    here.unanswered.add('pull')
    await here.engine.pass(SPACE)
    expect(here.disk.files.has(`${ROOT}/Work/Notes.md`)).toBe(false)
    await here.disk.remove(`${ROOT}/Work`)
    await here.engine.removed(`${ROOT}/Work`)
    here.unanswered.clear()
    await here.engine.pass(SPACE)
    const live = (await account.view()).entries.map((entry) => entry.name)
    expect(live).toEqual(expect.arrayContaining(['Work', 'Notes.md']))
    expect(await textOn(account, note ?? '')).toBe('eggs mk7z')
  })
  test('takes a note in it whose words this device had pulled', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd0')
    const here = await device(account, 'd1')
    await there.disk.mkdir(`${ROOT}/Work`)
    await there.engine.created(`${ROOT}/Work`, true)
    await there.disk.typed(`${ROOT}/Work/Notes.md`, 'eggs mk8z')
    await there.engine.created(`${ROOT}/Work/Notes.md`, false, 'eggs mk8z')
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(here.disk.files.get(`${ROOT}/Work/Notes.md`)).toBe('eggs mk8z')
    await here.disk.remove(`${ROOT}/Work`)
    await here.engine.removed(`${ROOT}/Work`)
    await here.engine.pass(SPACE)
    const live = (await account.view()).entries.map((entry) => entry.name)
    expect(live).not.toContain('Work')
    expect(live).not.toContain('Notes.md')
  })
})
describe('a delete said while the feed brings back what this device made (#1068)', () => {
  async function deletedMidFeed(says: boolean) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const handle = account.handle.bind(account)
    let deleting = false
    account.handle = async (_device, route, body) => {
      if (route === 'feed' && deleting) {
        deleting = false
        await here.disk.remove(`${ROOT}/Work`)
        await here.engine.removed(`${ROOT}/Work`, 'trash-1')
      }
      const reply = await handle('account-d0', route, body)
      if (route !== 'feed' || says) return reply
      const page = unframe(reply) as Record<string, unknown>
      delete page.device
      return frame(page)
    }
    await here.disk.mkdir(`${ROOT}/Work`)
    const folder = await here.engine.created(`${ROOT}/Work`, true)
    await here.disk.typed(`${ROOT}/Work/Idea.md`, 'ship it mk6z')
    const note = await here.engine.created(`${ROOT}/Work/Idea.md`, false, 'ship it mk6z')
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    await here.disk.mkdir(`${ROOT}/Work/Deep`)
    const deep = await here.engine.created(`${ROOT}/Work/Deep`, true)
    deleting = true
    await here.engine.pass(SPACE)
    const shown = here.disk.folders.has(`${ROOT}/Work`)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const live = (await account.view()).entries.map((entry) => entry.id)
    return { here, shown, live, made: [folder, note, deep] }
  }
  test('is not put back on the disk while the account answers', async () => {
    const { here, shown, live, made } = await deletedMidFeed(true)
    expect(shown).toBe(false)
    expect(live.filter((id) => made.includes(id))).toEqual([])
    expect([...here.disk.folders].filter((path) => path.startsWith(`${ROOT}/Work`))).toEqual([])
  })
  test('against an account that does not say which device asks, ends the same', async () => {
    const { here, live, made } = await deletedMidFeed(false)
    expect(live.filter((id) => made.includes(id))).toEqual([])
    expect([...here.disk.folders].filter((path) => path.startsWith(`${ROOT}/Work`))).toEqual([])
    expect([...here.disk.files.keys()].filter((path) => path.includes('/Work/'))).toEqual([])
  })
})
describe('a delete put back (#1068)', () => {
  test('brings a folder back as the entries it was, words and all, made nowhere again', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    await here.disk.mkdir(`${ROOT}/Work`)
    const folder = await here.engine.created(`${ROOT}/Work`, true)
    await here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await here.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await here.engine.pass(SPACE)
    const words = here.disk.files.get(`${ROOT}/Work/Plan.md`) ?? ''
    await here.disk.remove(`${ROOT}/Work`)
    await here.engine.removed(`${ROOT}/Work`, 'trash-1')
    await here.engine.pass(SPACE)
    expect((await account.view()).entries.map((entry) => entry.id)).not.toContain(PLAN)
    await here.disk.mkdir(`${ROOT}/Work`)
    await here.disk.typed(`${ROOT}/Work/Plan.md`, words)
    expect(await here.engine.restored(`${ROOT}/Work`, 'trash-1')).toBe(true)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const live = (await account.view()).entries
    expect(live.map((entry) => entry.id).sort()).toEqual([PLAN, 'n2', folder].sort())
    expect(live.find((entry) => entry.id === PLAN)?.parent).toBe(folder)
    expect(await textOn(account, PLAN)).toBe(words)
    expect(here.disk.files.get(`${ROOT}/Work/Plan.md`)).toBe(words)
    expect(here.engine.core.spaces.get(SPACE)?.knownAt('Work/Plan.md')?.id).toBe(PLAN)
  })
  test('takes back a delete the account never heard of, with the note made here', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    here.online = false
    await here.disk.typed(`${ROOT}/Idea.md`, 'ship it mk5z')
    const note = await here.engine.created(`${ROOT}/Idea.md`, false, 'ship it mk5z')
    await here.disk.remove(`${ROOT}/Idea.md`)
    await here.engine.removed(`${ROOT}/Idea.md`, 'undo-1')
    await here.disk.typed(`${ROOT}/Idea.md`, 'ship it mk5z')
    expect(await here.engine.restored(`${ROOT}/Idea.md`, 'undo-1')).toBe(true)
    here.online = true
    await here.engine.pass(SPACE)
    expect((await account.view()).entries.map((entry) => entry.id)).toContain(note)
    expect(await textOn(account, note ?? '')).toBe('ship it mk5z')
  })
  test.each(['Work', 'Idea.md'])(
    'of %s, which the account never heard of, holds over a pass meanwhile',
    async (name) => {
      const here = await device()
      const path = `${ROOT}/${name}`
      const make = () => (name === 'Work' ? here.disk.mkdir(path) : here.disk.typed(path, 'ship it mk5z'))
      await make()
      const id = await here.engine.created(path, name === 'Work', 'ship it mk5z')
      await here.disk.remove(path)
      await here.engine.removed(path, 'undo-1')
      await make()
      const { world } = here.engine.core
      const { digest } = world
      world.digest = async (text) => {
        world.digest = digest
        await here.engine.pass(SPACE)
        return digest(text)
      }
      expect(await here.engine.restored(path, 'undo-1')).toBe(true)
      await here.engine.pass(SPACE)
      await here.engine.pass(SPACE)
      expect((await here.account.view()).entries.map((entry) => entry.id)).toContain(id)
      expect(here.engine.core.spaces.get(SPACE)?.knownAt(name)?.id).toBe(id)
    },
  )
  test('of a note another device brought back meanwhile keeps it where it is, over a later delete', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const third = await device(account, 'd2')
    const words = here.disk.files.get(`${ROOT}/Plan.md`) ?? ''
    await here.disk.remove(`${ROOT}/Plan.md`)
    await here.engine.removed(`${ROOT}/Plan.md`, 'trash-1')
    await here.engine.pass(SPACE)
    await there.disk.mkdir(`${ROOT}/Work`)
    await there.engine.created(`${ROOT}/Work`, true)
    await there.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await there.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(here.disk.files.has(`${ROOT}/Work/Plan.md`)).toBe(true)
    await third.engine.pass(SPACE)
    await third.disk.remove(`${ROOT}/Work/Plan.md`)
    await third.engine.removed(`${ROOT}/Work/Plan.md`)
    await third.engine.pass(SPACE)
    expect((await account.view()).entries.map((entry) => entry.id)).not.toContain(PLAN)
    await here.disk.typed(`${ROOT}/Plan.md`, words)
    expect(await here.engine.restored(`${ROOT}/Plan.md`, 'trash-1')).toBe(true)
    expect(here.disk.files.has(`${ROOT}/Plan.md`)).toBe(false)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const plan = (await account.view()).entries.find((entry) => entry.id === PLAN)
    expect(plan?.name).toBe('Plan.md')
    expect(plan?.parent).not.toBeNull()
    expect(here.engine.core.spaces.get(SPACE)?.knownAt('Work/Plan.md')?.id).toBe(PLAN)
    expect([...here.disk.files.keys()].filter((path) => path.endsWith('Plan.md'))).toEqual([`${ROOT}/Work/Plan.md`])
  })
  test('of a folder another device brought back meanwhile puts what it held into it', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await here.disk.mkdir(`${ROOT}/Work`)
    const folder = await here.engine.created(`${ROOT}/Work`, true)
    await here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await here.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await here.engine.pass(SPACE)
    await there.engine.pass(SPACE)
    const words = here.disk.files.get(`${ROOT}/Work/Plan.md`) ?? ''
    await here.disk.remove(`${ROOT}/Work`)
    await here.engine.removed(`${ROOT}/Work`, 'trash-1')
    await here.engine.pass(SPACE)
    await there.disk.mkdir(`${ROOT}/Home`)
    await there.engine.created(`${ROOT}/Home`, true)
    await there.disk.move(`${ROOT}/Work`, `${ROOT}/Home/Old`)
    await there.engine.moved(`${ROOT}/Work`, `${ROOT}/Home/Old`)
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(here.disk.folders.has(`${ROOT}/Home/Old`)).toBe(true)
    await here.disk.mkdir(`${ROOT}/Work`)
    await here.disk.typed(`${ROOT}/Work/Plan.md`, words)
    expect(await here.engine.restored(`${ROOT}/Work`, 'trash-1')).toBe(true)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const live = (await account.view()).entries
    expect(live.find((entry) => entry.id === folder)?.name).toBe('Old')
    expect(live.find((entry) => entry.id === PLAN)?.parent).toBe(folder)
    expect(await textOn(account, PLAN)).toBe(words)
    expect(here.disk.files.get(`${ROOT}/Home/Old/Plan.md`)).toBe(words)
    expect(here.disk.folders.has(`${ROOT}/Work`)).toBe(false)
  })
  test('of a folder that is here under another name takes no file along that sync does not know', async () => {
    const here = await device()
    await here.disk.mkdir(`${ROOT}/Work`)
    await here.engine.created(`${ROOT}/Work`, true)
    await here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await here.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await here.engine.pass(SPACE)
    const there = await device(here.account, 'd1')
    await there.engine.pass(SPACE)
    const words = here.disk.files.get(`${ROOT}/Work/Plan.md`) ?? ''
    await here.disk.remove(`${ROOT}/Work`)
    await here.engine.removed(`${ROOT}/Work`, 'trash-1')
    await here.engine.pass(SPACE)
    await there.disk.mkdir(`${ROOT}/Home`)
    await there.engine.created(`${ROOT}/Home`, true)
    await there.disk.move(`${ROOT}/Work`, `${ROOT}/Home/Old`)
    await there.engine.moved(`${ROOT}/Work`, `${ROOT}/Home/Old`)
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    await here.disk.mkdir(`${ROOT}/Work`)
    await here.disk.typed(`${ROOT}/Work/Plan.md`, words)
    await here.disk.typed(`${ROOT}/Work/Later.md`, 'not heard of yet')
    expect(await here.engine.restored(`${ROOT}/Work`, 'trash-1')).toBe(true)
    expect(here.disk.files.get(`${ROOT}/Home/Old/Plan.md`)).toBe(words)
    expect(here.disk.files.has(`${ROOT}/Work/Plan.md`)).toBe(false)
    expect(here.disk.files.get(`${ROOT}/Work/Later.md`)).toBe('not heard of yet')
  })
  test('of a note whose own file another program took away meanwhile leaves the copy where it lies', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const words = here.disk.files.get(`${ROOT}/Plan.md`) ?? ''
    await here.disk.remove(`${ROOT}/Plan.md`)
    await here.engine.removed(`${ROOT}/Plan.md`, 'trash-1')
    await here.engine.pass(SPACE)
    await there.disk.mkdir(`${ROOT}/Home`)
    await there.engine.created(`${ROOT}/Home`, true)
    await there.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Home/Moved.md`)
    await there.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Home/Moved.md`)
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(here.disk.files.has(`${ROOT}/Home/Moved.md`)).toBe(true)
    await here.disk.remove(`${ROOT}/Home/Moved.md`)
    await here.disk.mkdir(`${ROOT}/Home/Moved.md`)
    await here.disk.typed(`${ROOT}/Plan.md`, words)
    expect(await here.engine.restored(`${ROOT}/Plan.md`, 'trash-1')).toBe(true)
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe(words)
    await here.disk.rmdir(`${ROOT}/Home/Moved.md`)
    await here.engine.removed(`${ROOT}/Home/Moved.md`)
    await here.engine.created(`${ROOT}/Plan.md`, false, words)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe(words)
    expect(Object.values((await account.view()).texts).filter((text) => text === words)).toEqual([words])
  })
  test('is a file made where nothing was deleted by that word', async () => {
    const here = await device()
    await here.disk.typed(`${ROOT}/Other.md`, 'words')
    expect(await here.engine.restored(`${ROOT}/Other.md`, 'never')).toBe(false)
  })
})
describe('a note the account will not make under its id (#1068)', () => {
  test('is made again under a new one, with its words, and nothing is left unsent', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd1')
    await there.disk.typed(`${ROOT}/Gone.md`, 'old words')
    const gone = (await there.engine.created(`${ROOT}/Gone.md`, false, 'old words')) ?? ''
    await there.engine.pass(SPACE)
    await there.disk.remove(`${ROOT}/Gone.md`)
    await there.engine.removed(`${ROOT}/Gone.md`)
    await there.engine.pass(SPACE)
    const here = await device(account, 'd0')
    await here.disk.typed(`${ROOT}/Idea.md`, 'ship it mk7q')
    const made = (await here.engine.created(`${ROOT}/Idea.md`, false, 'ship it mk7q')) ?? ''
    const space = here.engine.core.spaces.get(SPACE)
    const entry = space?.entries.get(made)
    if (!space || !entry) throw new Error('no entry')
    space.drop(made)
    space.add({ ...entry, id: gone })
    for (const one of space.outbox) {
      if (one.record.t === 'op' && one.record.op.t === 'create' && one.record.op.id === made) {
        space.reword(one, { t: 'op', op: { ...one.record.op, id: gone, op: 'carried.c' } })
      }
    }
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const idea = (await account.view()).entries.find((one) => one.name === 'Idea.md')
    expect(idea?.id).toBeDefined()
    expect(idea?.id).not.toBe(gone)
    expect(await textOn(account, idea?.id ?? '')).toBe('ship it mk7q')
    expect(here.engine.core.spaces.get(SPACE)?.knownAt('Idea.md')?.id).toBe(idea?.id)
    expect(here.engine.waiting(SPACE)).toBe(false)
  })
})
describe('a move to another space', () => {
  const WORK = 'work'
  const WORK_ROOT = '/device/work'
  async function twoSpaces(): Promise<Device> {
    const here = await device()
    here.engine.stop()
    const writing = here.store.open()
    await writing.write([put('spaces', spaceRow(WORK, WORK_ROOT)), put('meta', rootRow(WORK, { rootId: 'disk' }))])
    await writing.cleanExit(true)
    await here.launch()
    here.online = false
    return here
  }
  function held(here: Device, space: string): string[] {
    const state = here.engine.core.spaces.get(space)
    if (!state) return []
    return [...state.entries.values()]
      .filter((entry) => state.isLive(entry.id))
      .map((entry) => `${entry.local_path} ${entry.kind}`)
      .sort()
  }
  test('nothing goes to a place in another space where a change was cut short and is not judged yet', async () => {
    const here = await twoSpaces()
    here.engine.core.spaces.get(WORK)?.doing.set('cut', { t: 'make', to: 'Plan.md' })
    const run = vi.fn(() => Promise.resolve())
    const moving = here.engine.moving(`${ROOT}/Plan.md`, `${WORK_ROOT}/Plan.md`, run)
    await expect(moving).rejects.toThrow(ChangedSince)
    expect(run).not.toHaveBeenCalled()
  })
  test('a file made in a folder on its way to another space is a note there, though a pass ends in between (lxorb/orden-issues#3068)', async () => {
    const here = await twoSpaces()
    here.engine.core.firsts.add(WORK)
    const [old, to] = [`${ROOT}/Old`, `${WORK_ROOT}/Old`]
    await here.disk.mkdir(old)
    await here.engine.created(old, true)
    await here.disk.typed(`${old}/New.md`, 'words mk5z')
    let passing: Promise<unknown> | undefined
    await here.engine.moving(old, to, async () => {
      await here.disk.move(old, to)
      expect(await here.engine.created(`${old}/New.md`, false, 'words mk5z')).toBeNull()
      await overOrHeldUp(here.engine, () => (passing = here.engine.pass(SPACE)))
    })
    await passing
    await here.engine.moved(old, to)
    await here.engine.pass(SPACE)
    expect(held(here, WORK)).toEqual(['Old folder', 'Old/New.md note'])
    const doc = await noteOf(here.engine, here.engine.entryAt(`${to}/New.md`)?.id ?? '')
    expect(doc?.text()).toBe('words mk5z')
  })
  test('what others wrote says so in the step that makes it there, asked before the note is let go of', async () => {
    const here = await twoSpaces()
    const [from, to] = [`${ROOT}/Theirs.md`, `${WORK_ROOT}/Theirs.md`]
    await here.disk.typed(from, 'theirs\n')
    await here.engine.created(from, false, 'theirs\n')
    const carried: string[] = []
    Object.assign(here.engine.core.world, {
      carries: (at: string, now: string) => here.engine.entryAt(at) && carried.push(now),
      theirs: (path: string) => carried.includes(path),
    } satisfies Partial<World>)
    await here.disk.move(from, to)
    await here.engine.moved(from, to)
    for (const name of ['Own.md', 'Late.md']) {
      await here.disk.typed(`${WORK_ROOT}/${name}`, `${name}\n`)
      await here.engine.created(`${WORK_ROOT}/${name}`, false, `${name}\n`)
    }
    carried.push(`${WORK_ROOT}/Late.md`)
    const sent: [string, true | undefined][] = []
    here.refuses = (route, body) => {
      const { ops = [] } = route === 'ops' ? (body as { ops?: Op[] }) : {}
      sent.push(...ops.flatMap((op): typeof sent => (op.t === 'create' ? [[op.name, op.theirs]] : [])))
      return false
    }
    here.online = true
    await here.engine.pass(WORK).catch(() => undefined)
    expect(sent).toEqual([
      ['Theirs.md', true],
      ['Own.md', undefined],
      ['Late.md', true],
    ])
  })
  test('a note that will not read is made in another space without words, to wait for them', async () => {
    const here = await twoSpaces()
    await here.disk.mkdir(`${ROOT}/Trip`)
    await here.engine.created(`${ROOT}/Trip`, true)
    await here.disk.typed(`${ROOT}/Trip/Map.md`, '# Map\n')
    await here.engine.created(`${ROOT}/Trip/Map.md`, false, '# Map\n')
    await here.disk.move(`${ROOT}/Trip`, `${WORK_ROOT}/Trip`)
    await here.disk.writeBytes(`${WORK_ROOT}/Trip/Map.md`, new Uint8Array([0x23, 0x20, 0xe9, 0x0a]))
    await here.engine.moved(`${ROOT}/Trip`, `${WORK_ROOT}/Trip`)
    expect(held(here, WORK)).toEqual(['Trip folder', 'Trip/Map.md note'])
    const map = here.engine.entryAt(`${WORK_ROOT}/Trip/Map.md`)
    expect((await noteOf(here.engine, map?.id ?? ''))?.text()).toBe('')
  })
  test('a file nobody made a note of that does not read is made a note without words there, not a folder, and never written over', async () => {
    const here = await twoSpaces()
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
    await here.disk.writeBytes(`${ROOT}/Latin.md`, latin)
    await here.disk.move(`${ROOT}/Latin.md`, `${WORK_ROOT}/Latin.md`)
    await here.engine.moved(`${ROOT}/Latin.md`, `${WORK_ROOT}/Latin.md`)
    expect(held(here, WORK)).toEqual(['Latin.md note'])
    const latinNote = here.engine.entryAt(`${WORK_ROOT}/Latin.md`)
    expect((await noteOf(here.engine, latinNote?.id ?? ''))?.text()).toBe('')
    expect(here.disk.bytes.get(`${WORK_ROOT}/Latin.md`)).toEqual(latin)
  })
  test('a folder nobody made a note of is made a folder there only when the disk is sure it is one', async () => {
    const here = await twoSpaces()
    for (const name of ['Sure', 'Unsure']) {
      await here.disk.mkdir(`${ROOT}/${name}`)
      await here.disk.move(`${ROOT}/${name}`, `${WORK_ROOT}/${name}`)
    }
    const sure = here.disk.folder.bind(here.disk)
    here.disk.folder = (path: string) =>
      path.endsWith('/Unsure') ? Promise.reject(new Error('would not say')) : sure(path)
    for (const name of ['Sure', 'Unsure']) await here.engine.moved(`${ROOT}/${name}`, `${WORK_ROOT}/${name}`)
    expect(held(here, WORK)).toEqual(['Sure folder'])
  })
  test('takes a folder with everything in it, each as the kind it was (#413)', async () => {
    const here = await twoSpaces()
    await here.disk.mkdir(`${ROOT}/Trip`)
    await here.engine.created(`${ROOT}/Trip`, true)
    for (const [name, text] of [
      ['Trip/Trip.md', '# Trip\n'],
      ['Trip/Map.md', '# Map\n'],
      ['Trip/Board.canvas', '{"nodes":[],"edges":[]}'],
    ] as const) {
      await here.disk.typed(`${ROOT}/${name}`, text)
      await here.engine.created(`${ROOT}/${name}`, false, text)
    }
    await here.disk.move(`${ROOT}/Trip`, `${WORK_ROOT}/Trip`)
    await here.engine.moved(`${ROOT}/Trip`, `${WORK_ROOT}/Trip`)
    expect(held(here, WORK)).toEqual([
      'Trip folder',
      'Trip/Board.canvas canvas',
      'Trip/Map.md note',
      'Trip/Trip.md note',
    ])
    expect(held(here, SPACE)).toEqual(['Ideas.md note', 'Plan.md note'])
    const map = here.engine.entryAt(`${WORK_ROOT}/Trip/Map.md`)
    expect((await here.engine.hold(map?.id ?? ''))?.text()).toBe('# Map\n')
  })
  test('takes a note the account knows, with its words, and leaves none behind', async () => {
    const here = await twoSpaces()
    await here.disk.move(`${ROOT}/Plan.md`, `${WORK_ROOT}/Plan.md`)
    await here.engine.moved(`${ROOT}/Plan.md`, `${WORK_ROOT}/Plan.md`)
    expect(held(here, WORK)).toEqual(['Plan.md note'])
    expect(held(here, SPACE)).toEqual(['Ideas.md note'])
    const plan = here.engine.entryAt(`${WORK_ROOT}/Plan.md`)
    expect(plan?.id).not.toBe(PLAN)
    expect((await here.engine.hold(plan?.id ?? ''))?.text()).toBe(SEEDED[0]?.text)
  })
})
describe('the folder watcher', () => {
  test('hears the engine’s own new folder as that folder, never a second one', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await there.engine.created(`${ROOT}/Work`, true)
    await there.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Work/Plan.md`)
    await there.engine.pass(SPACE)
    const { say, stop } = await hearing({ engine: here.engine })
    const mkdir = here.disk.mkdir.bind(here.disk)
    let echoed: Promise<void> = Promise.resolve()
    here.disk.mkdir = async (path) => {
      await mkdir(path)
      if (path !== `${ROOT}/Work`) return
      await overOrHeldUp(here.engine, () => (echoed = say({ changes: [{ ...created(path), dir: true }] })))
    }
    await here.engine.pass(SPACE)
    await echoed
    await here.engine.pass(SPACE)
    stop()
    const space = here.engine.core.spaces.get(SPACE)
    const folders = [...(space?.entries.values() ?? [])].filter((entry) => entry.kind === 'folder' && !entry.deleted)
    expect(folders.map((folder) => folder.local_path)).toEqual(['Work'])
    expect(await here.disk.exists(`${ROOT}/Work/Plan.md`)).toBe(true)
  })
  test('makes a file it was told changed and has no entry for', async () => {
    const here = await device()
    const { say, stop } = await hearing({ engine: here.engine })
    await here.disk.typed(`${ROOT}/Late.md`, 'late\n')
    await here.disk.mkdir(`${ROOT}/Quiet`)
    const told = (path: string, dir: boolean) => ({ kind: 'modified', path, dir, size: 1, mtime: 1, id: null })
    await say({ changes: [told(`${ROOT}/Late.md`, false), told(`${ROOT}/Quiet`, true)] })
    stop()
    expect(here.engine.entryAt(`${ROOT}/Late.md`)).not.toBeNull()
    expect(here.engine.entryAt(`${ROOT}/Quiet`)).toBeFalsy()
  })
  test.each(['modified', 'created'])(
    'leaves a space alone until its first pass is done: a %s event makes nothing',
    async (kind) => {
      const here = await device()
      const { say, stop } = await hearing({ engine: here.engine, ready: () => false })
      await here.disk.typed(`${ROOT}/Late.md`, 'late\n')
      await say({ changes: [{ ...created(`${ROOT}/Late.md`), kind }] })
      stop()
      expect(here.engine.entryAt(`${ROOT}/Late.md`)).toBeFalsy()
    },
  )
  async function listening(engine: Engine) {
    const moves: string[] = []
    const { say, stop } = await hearing({
      engine,
      tell: ({ changes }) => {
        for (const one of changes) if (one.kind === 'renamed') moves.push(`${one.from} -> ${one.path}`)
      },
    })
    const look = (path: string) => {
      onDisk.mockResolvedValueOnce([{ path, dir: false, size: 1, mtime: 1, id: null }])
      return say({ scan: true })
    }
    return { say: (...changes: SpaceChange[]) => say({ changes }), look, moves, stop }
  }
  const removed = (path: string): SpaceChange => ({ kind: 'removed', path, dir: false, id: null })
  const created = (path: string) => ({
    kind: 'created' as const,
    path,
    dir: false,
    size: 0,
    mtime: 0,
    id: null,
  })
  test('hears a rename the file list makes, halfway, as nothing: one rename, the note itself (#1068)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const { say, stop } = await listening(here.engine)
    await here.engine.moving(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`, async () => {
      await here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`)
      await overOrHeldUp(here.engine, () => say(removed(`${ROOT}/Plan.md`), created(`${ROOT}/Goals.md`)))
    })
    await say(removed(`${ROOT}/Plan.md`), created(`${ROOT}/Goals.md`))
    await here.engine.pass(SPACE)
    stop()
    const live = (await account.view()).entries
    expect(live.map((entry) => [entry.id, entry.name]).sort()).toEqual([
      ['n1', 'Goals.md'],
      ['n2', 'Ideas.md'],
    ])
    expect(here.engine.entryAt(`${ROOT}/Goals.md`)?.id).toBe(PLAN)
  })
  test.each(['a change', 'a look at the whole space'])(
    'hears by %s of a note put back beside a taken name only once it is told whose it is (lxorb/orden-issues#2587)',
    async (how) => {
      const here = await device()
      const { say, look, stop } = await listening(here.engine)
      const [taken, beside] = [`${ROOT}/Plan.md`, `${ROOT}/Plan 2.md`]
      const words = (await here.disk.read(taken)) ?? ''
      await here.disk.remove(taken)
      await here.engine.removed(taken, 'trash-1')
      await here.disk.typed(taken, 'another note')
      await here.engine.created(taken, false, 'another note')
      await here.engine.making(taken, async () => {
        await here.disk.typed(beside, words)
        await overOrHeldUp(here.engine, () => (how === 'a change' ? say(created(beside)) : look(beside)))
        await here.engine.restored(beside, 'trash-1')
      })
      await say()
      stop()
      expect(here.engine.entryAt(beside)?.id).toBe(PLAN)
    },
  )
  test.each(['told at once', 'told by the watcher'])(
    'a file made in a folder while sync moves the folder is a note where the folder went, %s (lxorb/orden-issues#3068)',
    async (how) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const [here, there] = [await device(account, 'd0'), await device(account, 'd1')]
      const [old, fresh] = [`${ROOT}/Old`, `${ROOT}/Fresh`]
      await there.disk.mkdir(old)
      await there.engine.created(old, true)
      await there.engine.pass(SPACE)
      await here.engine.pass(SPACE)
      await there.engine.moving(old, fresh, () => there.disk.move(old, fresh))
      await there.engine.pass(SPACE)
      await here.disk.typed(`${old}/New.md`, 'words mk3z')
      const move = here.disk.move.bind(here.disk)
      let told: Promise<string | null> | undefined
      here.disk.move = async (from, to) => {
        await move(from, to)
        if (how === 'told at once') told = here.engine.created(`${old}/New.md`, false, 'words mk3z')
      }
      await here.engine.pass(SPACE)
      if (how === 'told by the watcher') await here.engine.foreign(`${old}/New.md`)
      const entry = here.engine.entryAt(`${fresh}/New.md`)
      expect(entry).not.toBeNull()
      if (told) expect(await told).toBe(entry?.id)
      expect(here.engine.entryAt(`${old}/New.md`)).toBeNull()
      await here.engine.pass(SPACE)
      const { entries, texts } = await account.view()
      expect(entries.map((one) => one.name).sort()).toEqual(['Fresh', 'Ideas.md', 'New.md', 'Plan.md'])
      expect(texts[entry?.id ?? '']).toBe('words mk3z')
    },
  )
  test.each([
    'told by the watcher',
    'told before the move',
    'told as the move begins',
    'told as the folder is moved',
    'told after it',
  ])(
    'a file made in a folder a person moves is a note where the folder went, %s (lxorb/orden-issues#3068)',
    async (how) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await device(account)
      const [old, fresh] = [`${ROOT}/Old`, `${ROOT}/Fresh`]
      await here.disk.mkdir(old)
      await here.engine.created(old, true)
      await here.engine.pass(SPACE)
      await here.disk.typed(`${old}/New.md`, 'words mk3z')
      let told: Promise<unknown> | undefined
      const tell = async (now: string) => {
        if (now !== how) return
        await overOrHeldUp(here.engine, () => (told = here.engine.created(`${old}/New.md`, false, 'words mk3z')))
      }
      await tell('told before the move')
      await here.engine.moving(old, fresh, async () => {
        await tell('told as the move begins')
        await here.disk.move(old, fresh)
        await tell('told as the folder is moved')
      })
      await tell('told after it')
      if (how === 'told by the watcher') await here.engine.foreign(`${old}/New.md`)
      await told
      await here.engine.pass(SPACE)
      await here.engine.pass(SPACE)
      expect(here.engine.entryAt(`${old}/New.md`)).toBeNull()
      const id = here.engine.entryAt(`${fresh}/New.md`)?.id ?? ''
      const { entries, texts } = await account.view()
      expect(entries.map((one) => one.name).sort()).toEqual(['Fresh', 'Ideas.md', 'New.md', 'Plan.md'])
      expect(texts[id]).toBe('words mk3z')
    },
  )
  test('a new file waits for the changes at its own place alone (lxorb/orden-issues#3068)', async () => {
    const here = await device()
    await here.engine.pass(SPACE)
    const space = here.engine.core.spaces.get(SPACE)
    if (!space) throw new Error('no space')
    let end: () => void = () => undefined
    const elsewhere = space.changes(
      ':Other',
      { t: 'make', to: 'Other' },
      () => new Promise<void>((over) => (end = over)),
    )
    await here.disk.typed(`${ROOT}/New.md`, 'words mk4z')
    expect(await here.engine.created(`${ROOT}/New.md`, false, 'words mk4z')).not.toBeNull()
    end()
    await elsewhere
  })
  test('reads a message that comes late against the disk as it is now (#1068)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const { say, stop } = await listening(here.engine)
    await here.engine.moving(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`, () =>
      here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`),
    )
    await here.disk.typed(`${ROOT}/Plan.md`, 'fresh mk3z')
    const fresh = await here.engine.created(`${ROOT}/Plan.md`, false, 'fresh mk3z')
    await say(removed(`${ROOT}/Plan.md`), created(`${ROOT}/Goals.md`))
    await here.engine.pass(SPACE)
    stop()
    const live = (await account.view()).entries.map((entry) => entry.id)
    expect(live.sort()).toEqual([PLAN, 'n2', fresh].sort())
  })
  test('hears a rename the engine makes for another device, halfway, as nothing (#1068)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await there.engine.moving(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`, () =>
      there.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`),
    )
    await there.engine.pass(SPACE)
    const { say, stop } = await listening(here.engine)
    const move = here.disk.move.bind(here.disk)
    here.disk.move = async (from: string, to: string) => {
      await move(from, to)
      await overOrHeldUp(here.engine, () => say(removed(from), created(to)))
    }
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    stop()
    const live = (await account.view()).entries.map((entry) => [entry.id, entry.name])
    expect(live.sort()).toEqual([
      ['n1', 'Goals.md'],
      ['n2', 'Ideas.md'],
    ])
    expect(here.engine.entryAt(`${ROOT}/Goals.md`)?.id).toBe(PLAN)
  })
  test.each([
    ['a rename', true],
    ['a deletion', false],
  ])(
    '%s of a note that sync is just renaming is taken in for that note (lxorb/orden-issues#2783)',
    async (_, stays) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await device(account, 'd0')
      const there = await device(account, 'd1')
      const [plan, goals, mine] = ['Plan.md', 'Goals.md', 'Mine.md'].map((name) => `${ROOT}/${name}`) as [
        string,
        string,
        string,
      ]
      await there.engine.moving(plan, goals, () => there.disk.move(plan, goals))
      await there.engine.pass(SPACE)
      const move = here.disk.move.bind(here.disk)
      let named: Promise<void> | undefined
      here.disk.move = async (from: string, to: string) => {
        await move(from, to)
        named ??= stays
          ? here.engine.moving(goals, mine, () => move(goals, mine))
          : here.engine.removing(goals, () => here.disk.remove(goals))
      }
      await here.engine.pass(SPACE)
      await named
      expect([here.engine.isLive(PLAN), here.engine.entryAt(mine)?.id]).toEqual(
        stays ? [true, PLAN] : [false, undefined],
      )
    },
  )
  test.each([
    { first: ['Plan.md', 'Goals.md'], then: ['Ideas.md', 'Plan.md'], last: ['Plan.md', 'Mine.md'] },
    { first: ['Work', 'Old'], then: ['Other', 'Work'], last: ['Plan.md', 'Work/Plan.md'] },
  ])(
    'a move asked for while its place is given to something else is told as changed, and moves nothing: $last (lxorb/orden-issues#3327)',
    async ({ first, then, last }) => {
      const here = await device(new ReferenceAccount(new Clock(), SEEDED), 'd0')
      for (const folder of ['Work', 'Other']) {
        await here.disk.mkdir(`${ROOT}/${folder}`)
        await here.engine.created(`${ROOT}/${folder}`, true)
      }
      const move = here.disk.move.bind(here.disk)
      const moves = ([from, to]: string[], meanwhile = tableHeard) => {
        const [was, now] = [`${ROOT}/${from ?? ''}`, `${ROOT}/${to ?? ''}`]
        return here.engine.moving(was, now, async () => {
          await meanwhile()
          await move(was, now)
        })
      }
      let others: Promise<PromiseSettledResult<void>[]> | undefined
      await moves(first, async () => {
        others = Promise.allSettled([moves(then), moves(last)])
        await tableHeard()
      })
      const [two, three] = (await others) ?? []
      expect(two).toEqual({ status: 'fulfilled' })
      expect(three).toMatchObject({ status: 'rejected', reason: expect.any(ChangedSince) as unknown })
      await here.engine.pass(SPACE)
      const rows = [...(here.engine.core.spaces.get(SPACE)?.entries.values() ?? [])]
      const files = rows.filter((row) => row.kind !== 'folder').map((row) => `${ROOT}/${row.local_path}`)
      expect([...here.disk.files.keys()].sort()).toEqual(files.sort())
      expect(here.engine.placeOf(PLAN)).toBe(`${ROOT}/${first[0] === 'Plan.md' ? 'Goals.md' : 'Plan.md'}`)
    },
  )
  test.each([
    { mine: 'Goals.md', theirs: 'Work/Plan.md' },
    { mine: 'Work/Plan.md', theirs: 'Goals.md' },
  ])(
    'a move to $mine the disk would not make takes back only what it changed, not what another device did meanwhile: $theirs (lxorb/orden-issues#3327)',
    async ({ mine, theirs }) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const [here, there] = [await device(account, 'd0'), await device(account, 'd1')]
      await there.disk.mkdir(`${ROOT}/Work`)
      await there.engine.created(`${ROOT}/Work`, true)
      await there.engine.pass(SPACE)
      await here.engine.pass(SPACE)
      const [plan, moved] = [`${ROOT}/Plan.md`, `${ROOT}/${theirs}`]
      await there.engine.moving(plan, moved, () => there.disk.move(plan, moved))
      await there.engine.pass(SPACE)
      let passing: Promise<unknown> | undefined
      const acting = here.engine.moving(plan, `${ROOT}/${mine}`, async () => {
        passing = here.engine.pass(SPACE)
        await tableHeard()
        throw new Error('in use')
      })
      await expect(acting).rejects.toThrow('in use')
      await passing
      await here.engine.pass(SPACE)
      expect(here.engine.placeOf(PLAN)).toBe(moved)
      expect(here.disk.files.has(moved)).toBe(true)
    },
  )
  test('a deletion by a path that names another note once sync is done with the first deletes neither (lxorb/orden-issues#3327)', async () => {
    const here = await device(new ReferenceAccount(new Clock(), SEEDED), 'd0')
    const space = here.engine.core.spaces.get(SPACE)
    const [plan, ideas] = ['Plan.md', 'Ideas.md'].map((name) => here.engine.entryAt(`${ROOT}/${name}`))
    if (!space || !plan || !ideas) throw new Error('no entry')
    let settled: () => void = () => undefined
    space.settling.set(plan.id, new Promise<void>((resolve) => (settled = resolve)))
    const run = vi.fn(() => Promise.resolve())
    const removing = here.engine.removing(`${ROOT}/Plan.md`, run)
    await tableHeard()
    space.put(plan, { local_path: 'Goals.md' })
    space.put(ideas, { local_path: 'Plan.md' })
    settled()
    await expect(removing).rejects.toThrow(ChangedSince)
    expect(run).not.toHaveBeenCalled()
  })
  test('a file moved to be the paper of a notebook is no file of its own any more', async () => {
    const here = await device(new ReferenceAccount(new Clock(), SEEDED), 'd0')
    const [plan, paper] = [`${ROOT}/Plan.md`, `${ROOT}/Lecture.pages.pdf`]
    await here.disk.typed(`${ROOT}/Lecture.pages`, '{}')
    await here.engine.moving(plan, paper, () => here.disk.move(plan, paper))
    await here.engine.moved(plan, paper)
    expect([here.engine.isLive(PLAN), here.engine.entryAt(paper)]).toEqual([false, null])
  })
  test('a file sync hears of only while a person deletes it is deleted everywhere (lxorb/orden-issues#3327)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const path = `${ROOT}/Late.md`
    await here.disk.typed(path, 'mk9z')
    await here.engine.removing(path, async () => {
      await here.engine.created(path, false, 'mk9z')
      expect(here.engine.entryAt(path)).not.toBeNull()
      await here.disk.remove(path)
    })
    await here.engine.pass(SPACE)
    expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Plan.md'])
  })
  test('sync leaves a folder where it is while a person holds a note in it, and moves it once they let go (lxorb/orden-issues#3327)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const [plan, old, later] = ['Plan.md', 'Old', 'New'].map((name) => `${ROOT}/${name}`) as [string, string, string]
    const at = `${old}/Plan.md`
    await here.disk.mkdir(old)
    await here.engine.created(old, true)
    await here.engine.moving(plan, at, () => here.disk.move(plan, at))
    await here.engine.pass(SPACE)
    await there.engine.pass(SPACE)
    await there.engine.moving(old, later, () => there.disk.move(old, later))
    await there.engine.pass(SPACE)
    const lies = () => [...here.disk.files.keys()].filter((path) => path.endsWith('.md') && !path.endsWith('Ideas.md'))
    await here.engine.holding(
      () => at,
      async () => {
        await here.engine.pass(SPACE)
        expect(lies()).toEqual([at])
        await here.engine.moving(at, `${old}/Mine.md`, () => here.disk.move(at, `${old}/Mine.md`))
      },
    )
    expect(lies()).toEqual([`${later}/Mine.md`])
  })
  test('takes in a note made where the engine has moved another away and not recorded it yet (lxorb/orden-issues#2865)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const [plan, goals] = [`${ROOT}/Plan.md`, `${ROOT}/Goals.md`]
    await there.engine.moving(plan, goals, () => there.disk.move(plan, goals))
    await there.engine.pass(SPACE)
    const move = here.disk.move.bind(here.disk)
    let made: Promise<string | null> | undefined
    here.disk.move = async (from: string, to: string) => {
      await move(from, to)
      if (from !== plan || made) return
      await here.disk.typed(plan, 'mine mk1z')
      made = here.engine.created(plan, false, 'mine mk1z')
    }
    await here.engine.pass(SPACE)
    const id = (await made) ?? ''
    await here.engine.pass(SPACE)
    expect(here.engine.entryAt(goals)?.id).toBe(PLAN)
    expect(here.engine.entryAt(plan)?.id).toBe(id)
    expect((await account.view()).texts[id]).toBe('mine mk1z')
  })
  test('takes in a file put where another device’s note of that name has yet to come (lxorb/orden-issues#2763)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await there.disk.typed(`${ROOT}/Later.md`, 'theirs mk1z')
    await there.engine.created(`${ROOT}/Later.md`, false, 'theirs mk1z')
    await there.engine.pass(SPACE)
    await here.disk.typed(`${ROOT}/Later.md`, 'mine mk2z')
    const { say, stop } = await listening(here.engine)
    await here.engine.pass(SPACE)
    await say(created(`${ROOT}/Later.md`))
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    stop()
    const both = ['mine mk2z', 'theirs mk1z']
    const { entries, texts } = await account.view()
    const later = entries.filter((entry) => entry.name.startsWith('Later'))
    expect(later.map((entry) => texts[entry.id]).sort()).toEqual(both)
    const files = [...here.disk.files].filter(([path]) => path.startsWith(`${ROOT}/Later`))
    expect(files.map(([, text]) => text).sort()).toEqual(both)
  })
  test('reads every file once in a store of v0.23.4, whatever times it noted (lxorb/orden-issues#2769)', async () => {
    const here = await device()
    const { core } = here.engine
    await here.engine.foreign(`${ROOT}/Plan.md`, false, { mtime: 1, size: 1 })
    core.owe('meta', rootKey(SPACE))
    await core.commit()
    here.engine.stop()
    await here.disk.typed(`${ROOT}/Plan.md`, 'never read mk1z')
    await here.launch()
    const { look, stop } = await listening(here.engine)
    await look(`${ROOT}/Plan.md`)
    await here.engine.pass(SPACE)
    stop()
    expect(await textOn(here.account, PLAN)).toBe('never read mk1z')
  })
  test('keeps what is still to be let go in a row that v0.23.4 reads as its own, and reads the row of v0.23.4 (lxorb/orden-issues#3068)', () => {
    const going = new Map([['Plan.md', 'hash']])
    const row = keepingRow(SPACE, { on: true, used: new Tracked(() => undefined), going })
    const value = JSON.parse(String(row.value)) as { going: unknown }
    expect(value.going).toEqual(['Plan.md'])
    expect(keepingOf(row)?.[1].going).toEqual(going)
    const older = { ...row, value: JSON.stringify({ on: true, used: {}, going: ['Plan.md'] }) }
    expect(keepingOf(older)?.[1].going).toEqual(new Map([['Plan.md', '']]))
  })
  test('keeps what it saw of a folder in a row that v0.23.4 takes for its own and drops with its first commit (lxorb/orden-issues#2848)', () => {
    const row = rootRow(SPACE, { rootId: 'drive', left: 'other' })
    expect(row.key).toBe(`want:${SPACE}`)
    expect(wantedOf(row)).toEqual({ space: SPACE, wanted: new Map() })
    expect(rootOf(row)).toEqual([SPACE, { rootId: 'drive', left: 'other' }])
    for (const value of [null, '', '{', 'null', '[]', '{}']) expect(rootOf({ ...row, value })).toBeNull()
  })
  test.each([
    ['its own hash (lxorb/orden-issues#2826)', (older: string) => older],
    ['the hash of other words (lxorb/orden-issues#2913)', () => 'other words'],
  ])('writes a file that v0.23.4 left behind its note, with %s', async (_, hashed) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    const plan = `${ROOT}/Plan.md`
    await there.disk.typed(plan, 'newer mk1z')
    await there.engine.foreign(plan)
    await there.engine.pass(SPACE)
    const older = here.disk.files.get(plan) ?? ''
    await here.engine.pass(SPACE)
    const { core } = here.engine
    const [space, entry] = [core.spaces.get(SPACE), here.engine.entryAt(plan)]
    if (!space || !entry) throw new Error('no note')
    here.disk.files.set(plan, older)
    wroteNow(core, space, entry, older, await core.world.digest(hashed(older)))
    core.owe('meta', rootKey(SPACE))
    await core.commit()
    here.engine.stop()
    await here.launch()
    const { look, stop } = await listening(here.engine)
    await look(plan)
    await here.engine.pass(SPACE)
    stop()
    expect(here.disk.files.get(plan)).toBe('newer mk1z')
  })
  test.each(['sync', 'a person'])(
    'takes in what another program writes under the old name while %s renames the note (lxorb/orden-issues#2771)',
    async (who) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const [here, there] = [await device(account, 'd0'), await device(account, 'd1')]
      const [from, to] = [`${ROOT}/Plan.md`, `${ROOT}/Goals.md`]
      const mover = who === 'sync' ? there : here
      const { say, stop } = await listening(here.engine)
      const move = here.disk.move.bind(here.disk)
      here.disk.move = async (one: string, other: string) => {
        await move(one, other)
        await here.disk.typed(from, 'mk5z')
        await overOrHeldUp(here.engine, () => say({ ...created(from), kind: 'modified' }))
      }
      await mover.engine.moving(from, to, () => mover.disk.move(from, to))
      for (const one of [mover, here, mover, there]) await one.engine.pass(SPACE)
      await say()
      for (const one of [here, there]) await one.engine.pass(SPACE)
      stop()
      expect(here.engine.entryAt(to)?.id).toBe(PLAN)
      expect(here.engine.entryAt(from)).toBeTruthy()
      expect(await there.disk.read(from)).toBe('mk5z')
      expect(await there.disk.read(to)).toBe(await here.disk.read(to))
    },
  )
  test('takes in a file that stands where a note of the account is to be written (lxorb/orden-issues#2771)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const [here, there] = [await device(account, 'd0'), await device(account, 'd1')]
    const path = `${ROOT}/New.md`
    await there.disk.typed(path, 'theirs')
    await there.engine.created(path, false, 'theirs')
    await there.engine.pass(SPACE)
    const { say, stop } = await listening(here.engine)
    await here.disk.typed(path, 'mine')
    await here.engine.pass(SPACE)
    await say(created(path))
    for (const one of [here, here, there, there]) await one.engine.pass(SPACE)
    stop()
    for (const one of [here, there]) {
      const words = ['New.md', 'New 2.md'].map((name) => one.disk.files.get(`${ROOT}/${name}`))
      expect(words.sort()).toEqual(['mine', 'theirs'])
    }
  })
  test.each(['while another change is open', 'while its words are read'])(
    'knows a note that is put back %s, with the name heard of, as the note it was (lxorb/orden-issues#2771)',
    async (when) => {
      const here = await device()
      const { say, stop } = await listening(here.engine)
      const path = `${ROOT}/Plan.md`
      const words = (await here.disk.read(path)) ?? ''
      await here.disk.remove(path)
      await here.engine.removed(path, 'trash-1')
      let [end, read] = [(): void => undefined, (): void => undefined]
      const ended = new Promise<void>((over) => (end = over))
      const reading = new Promise<void>((begun) => (read = begun))
      const look = here.disk.look.bind(here.disk)
      here.disk.look = async (one) => {
        const seen = await look(one)
        if (one !== path) return seen
        read()
        await ended
        return seen
      }
      const other = when.includes('another') ? here.engine.making(`${ROOT}/Other.md`, () => ended) : null
      if (!other) await here.disk.typed(path, words)
      let heard: Promise<void> | undefined
      if (other) await overOrHeldUp(here.engine, () => (heard = say(created(path))))
      else {
        heard = here.engine.foreign(path)
        await reading
      }
      await here.engine.making(path, async () => {
        await here.disk.typed(path, words)
        end()
        await overOrHeldUp(here.engine, () => heard ?? ended)
        await here.engine.restored(path, 'trash-1')
      })
      await Promise.all([other, heard])
      stop()
      expect(here.engine.entryAt(path)?.id).toBe(PLAN)
    },
  )
  test.each([true, false])(
    'keeps the note whose name sync changed and another program changed back, removal last: %s (lxorb/orden-issues#2771)',
    async (last) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const [here, there] = [await device(account, 'd0'), await device(account, 'd1')]
      const [from, to] = [`${ROOT}/Plan.md`, `${ROOT}/Goals.md`]
      const { say, stop } = await listening(here.engine)
      await there.engine.moving(from, to, () => there.disk.move(from, to))
      await there.engine.pass(SPACE)
      await here.engine.pass(SPACE)
      const words = (await here.disk.read(to)) ?? ''
      const row = here.engine.entryAt(to)
      expect(row?.id).toBe(PLAN)
      const { core } = here.engine
      const space = core.spaces.get(SPACE)
      if (row) space?.put(row, { written_hash: await core.world.digest(words) })
      await here.disk.move(to, from)
      onDisk.mockResolvedValueOnce(
        [...here.disk.files].map(([path, text]) => ({
          path,
          dir: false,
          size: new TextEncoder().encode(text).length,
          mtime: 1,
          id: null,
        })),
      )
      const back = { ...created(from), kind: 'modified' as const, size: new TextEncoder().encode(words).length }
      await say(...(last ? [back, removed(to)] : [removed(to), back]))
      for (const one of [here, there, here, there]) await one.engine.pass(SPACE)
      stop()
      expect([here.engine.entryAt(from)?.id, there.engine.entryAt(from)?.id]).toEqual([PLAN, PLAN])
      expect((await account.view()).entries.find((one) => one.id === PLAN)?.name).toBe('Plan.md')
    },
  )
  test('takes in the words of a note that has another name by the time they are read (lxorb/orden-issues#2771)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account)
    const [from, to] = [`${ROOT}/Plan.md`, `${ROOT}/Goals.md`]
    const { say, stop } = await listening(here.engine)
    await here.disk.typed(from, 'mk5z')
    await here.disk.move(from, to)
    await say({ ...created(from), kind: 'modified' })
    await say({ ...created(to), kind: 'renamed', from })
    await here.engine.pass(SPACE)
    stop()
    expect(here.engine.entryAt(to)?.id).toBe(PLAN)
    expect(await textOn(account, PLAN)).toBe('mk5z')
  })
  test('keeps a file it heard of until the words of the account for that name are here (lxorb/orden-issues#2771)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const [here, there] = [await device(account, 'd0'), await device(account, 'd1')]
    const path = `${ROOT}/New.md`
    await there.disk.typed(path, 'theirs')
    await there.engine.created(path, false, 'theirs')
    await there.engine.pass(SPACE)
    const { say, stop } = await listening(here.engine)
    here.unanswered.add('pull')
    await here.disk.typed(path, 'mine')
    await here.engine.pass(SPACE).catch(() => null)
    await say(created(path))
    await here.engine.pass(SPACE).catch(() => null)
    expect(await here.disk.read(path)).toBe('mine')
    here.unanswered.clear()
    for (const one of [here, here, there, there]) await one.engine.pass(SPACE)
    stop()
    for (const one of [here, there]) {
      const words = ['New.md', 'New 2.md'].map((name) => one.disk.files.get(`${ROOT}/${name}`))
      expect(words.sort()).toEqual(['mine', 'theirs'])
    }
  })
  test.each(['New.md', 'Pic.png'])('takes in %s at the next pass if it did not read when heard of', async (name) => {
    const here = await device()
    Object.assign(here.engine.core.world, { blobs: bytesOf(here.disk) })
    const { say, stop } = await listening(here.engine)
    const path = `${ROOT}/${name}`
    const [look, readBytes] = [here.disk.look.bind(here.disk), here.disk.readBytes.bind(here.disk)]
    here.disk.look = () => Promise.reject(new Error('busy'))
    here.disk.readBytes = () => Promise.resolve(null)
    here.disk.bytes.set(path, new Uint8Array([65, 66]))
    await say(created(path))
    Object.assign(here.disk, { look, readBytes })
    await here.engine.pass(SPACE)
    stop()
    expect(here.engine.entryAt(path)).toBeTruthy()
  })
  test('takes in a note that does not read without words, to wait for them', async () => {
    const here = await device()
    const path = `${ROOT}/New.md`
    here.disk.bytes.set(path, new Uint8Array([0xff]))
    await here.engine.foreign(path)
    expect(here.engine.entryAt(path)?.kind).toBe('note')
  })
  test('says a rename another program made to everything kept by path (#1068)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const { say, moves, stop } = await listening(here.engine)
    await here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`)
    await say({ ...created(`${ROOT}/Goals.md`), kind: 'renamed', from: `${ROOT}/Plan.md` })
    stop()
    expect(here.engine.entryAt(`${ROOT}/Goals.md`)?.id).toBe(PLAN)
    expect(moves).toEqual([`${ROOT}/Plan.md -> ${ROOT}/Goals.md`])
  })
  test('hears a day’s note the file list makes, first, as the day’s note still (#1068)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd1')
    await there.disk.typed(`${ROOT}/2026-11-04.md`, 'there mk1z')
    await there.engine.created(`${ROOT}/2026-11-04.md`, false, 'there mk1z', '')
    await there.engine.pass(SPACE)
    const here = await device(account, 'd0')
    const { say, stop } = await listening(here.engine)
    await here.disk.typed(`${ROOT}/2026-11-04.md`, 'here mk2z')
    await say(created(`${ROOT}/2026-11-04.md`))
    await here.engine.created(`${ROOT}/2026-11-04.md`, false, 'here mk2z', '')
    stop()
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const days = (await account.view()).entries.filter((entry) => entry.name.startsWith('2026'))
    expect(days).toHaveLength(1)
    const words = await textOn(account, days[0]?.id ?? '')
    expect(words).toContain('mk1z')
    expect(words).toContain('mk2z')
  })
  test('a day’s note opened as its file goes into the other one is folded in once it is closed (lxorb/orden-issues#2530)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd1')
    const here = await device(account, 'd0')
    const day = `${ROOT}/2026-11-04.md`
    await there.disk.typed(day, 'there mk1z')
    await there.engine.created(day, false, 'there mk1z', '')
    await there.engine.pass(SPACE)
    await here.disk.typed(day, 'here mk2z')
    const mine = (await here.engine.created(day, false, 'here mk2z', '')) ?? ''
    const remove = here.disk.remove.bind(here.disk)
    here.disk.remove = async (path, was) => {
      if (path === day) here.engine.core.pinned.add(mine)
      await remove(path, was)
    }
    await here.engine.pass(SPACE)
    expect(here.engine.core.pinned.delete(mine)).toBe(true)
    await here.engine.pass(SPACE)
    const days = (await account.view()).entries.filter((entry) => entry.name.startsWith('2026'))
    expect(days).toHaveLength(1)
    for (const words of [await textOn(account, days[0]?.id ?? ''), here.disk.files.get(day)]) {
      expect(words).toContain('mk1z')
      expect(words).toContain('mk2z')
    }
  })
  test('a move said first keeps the name the account has where this disk spells it its own way', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const space = here.engine.core.spaces.get(SPACE)
    const entry = here.engine.entryAt(`${ROOT}/Plan.md`)
    if (!space || !entry) throw new Error('no entry')
    await here.disk.move(`${ROOT}/Plan.md`, `${ROOT}/_Plan.md`)
    space.put(entry, { local_path: '_Plan.md' })
    await here.engine.moving(`${ROOT}/_Plan.md`, `${ROOT}/Work/_Plan.md`, () =>
      here.disk.move(`${ROOT}/_Plan.md`, `${ROOT}/Work/_Plan.md`),
    )
    await here.engine.pass(SPACE)
    const names = (await account.view()).entries.map((one) => one.name)
    expect(names).toContain('Plan.md')
    expect(names).not.toContain('_Plan.md')
    const now = here.engine.placeOf(entry.id) ?? ''
    await expect(
      here.engine.moving(now, `${ROOT}/Work/Goals.md`, () => Promise.reject(new Error('in use'))),
    ).rejects.toThrow('in use')
    await here.engine.pass(SPACE)
    const after = (await account.view()).entries.map((one) => one.name)
    expect(after).toContain('Plan.md')
    expect(after).not.toContain('Goals.md')
  })
  test('puts a rename back where the disk would not make it (#1068)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    await expect(
      here.engine.moving(`${ROOT}/Plan.md`, `${ROOT}/Goals.md`, () => Promise.reject(new Error('in use'))),
    ).rejects.toThrow('in use')
    await here.engine.pass(SPACE)
    const live = (await account.view()).entries.map((entry) => entry.name)
    expect(live.sort()).toEqual(['Ideas.md', 'Plan.md'])
    expect(here.engine.entryAt(`${ROOT}/Plan.md`)?.id).toBe(PLAN)
  })
  test('hears the space’s own hidden inbox, and no other hidden file (#1044)', async () => {
    const here = await device()
    const { say, stop } = await hearing({ engine: here.engine })
    await here.disk.typed(`${ROOT}/.Inbox.md`, '- [ ] Call the bank\n')
    await here.disk.typed(`${ROOT}/.secret.md`, 'not for anybody')
    await say({ changes: [created(`${ROOT}/.Inbox.md`), created(`${ROOT}/.secret.md`)] })
    const space = here.engine.core.spaces.get(SPACE)
    expect(space?.knownAt('.Inbox.md')).toBeTruthy()
    expect(space?.knownAt('.secret.md')).toBeFalsy()
    await here.engine.pass(SPACE)
    const account = await here.account.view()
    const inbox = account.entries.find((one) => one.name === '.Inbox.md')
    expect(inbox && account.texts[inbox.id]).toBe('- [ ] Call the bank\n')
    expect(account.entries.some((one) => one.name === '.secret.md')).toBe(false)
    stop()
  })
  test('tells the reader once when the limit of watched folders is reached', async () => {
    const here = await device()
    told.mockReset()
    const { say, stop } = await hearing({ engine: here.engine })
    for (let once = 0; once < 2; once += 1) await say({ scan: true, unwatched: 'limit' })
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1))
    expect(told.mock.calls[0]?.[0]).toBe('Some changes may not be noticed')
    expect(String(told.mock.calls[0]?.[1])).toContain('fs.inotify.max_user_watches')
    stop()
  })
  test('scans a space paired after it started, once', async () => {
    const here = await device()
    const scanned: string[] = []
    const { follow, say, stop } = await hearing({
      engine: here.engine,
      tell: ({ root }) => {
        scanned.push(root)
      },
    })
    here.engine.core.addSpace('later', '/device/later', 'owner')
    follow()
    follow()
    await say()
    const both = [ROOT, '/device/later']
    expect(scanned).toEqual(both)
    stop()
    expect(scanned).toEqual([...both, ...both])
  })
})
describe('a pairing not committed yet', () => {
  test('is already the folder the space is at, joined and then renamed', async () => {
    const here = await device()
    const core = here.engine.core
    core.addSpace('team', '/device/Team', 'write')
    expect(core.spaces.get('team')?.row.root).toBe('/device/Team')
    core.rootMoved('team', '/device/Crew')
    expect(core.spaces.get('team')?.row).toMatchObject({ root: '/device/Crew', role: 'write' })
    await core.commit()
    expect(core.spaces.get('team')?.row.root).toBe('/device/Crew')
  })
})
describe('another sync tool’s copy', () => {
  const CLASH = 'Plan (# Name clash 2026-10-05 a1b2c3C #).md'
  const WITH_CLASH: readonly Seeded[] = [...SEEDED, { id: 'n9', name: CLASH, text: 'theirs\n' }]
  const names = async (account: ReferenceAccount) => (await account.view()).entries.map((entry) => entry.name)
  test('made here never reaches the account, and is not an entry here', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account)
    here.disk.files.set(`${ROOT}/${CLASH}`, 'theirs\n')
    await here.engine.created(`${ROOT}/${CLASH}`, false, 'theirs\n')
    await here.engine.created(`${ROOT}/Old (# Name clash 2026-10-05 a1b2c3C #)`, true)
    await here.engine.pass(SPACE)
    expect(await names(account)).toEqual(['Plan.md', 'Ideas.md'])
    expect(here.engine.entryAt(`${ROOT}/${CLASH}`)).toBeNull()
    expect(here.engine.waiting(SPACE)).toBe(false)
  })
  test('one the account has is a note like any other', async () => {
    const account = new ReferenceAccount(new Clock(), WITH_CLASH)
    const here = await device(account, 'd0', WITH_CLASH)
    const fresh = await device(account, 'd1', [])
    here.disk.files.set(`${ROOT}/${CLASH}`, 'theirs, edited\n')
    await here.engine.foreign(`${ROOT}/${CLASH}`)
    await here.engine.pass(SPACE)
    await fresh.engine.pass(SPACE)
    expect(await textOn(account, 'n9')).toBe('theirs, edited\n')
    expect(fresh.disk.files.get(`${ROOT}/${CLASH}`)).toBe('theirs, edited\n')
  })
  test('is counted, and taken off the account on request with every file left', async () => {
    const account = new ReferenceAccount(new Clock(), WITH_CLASH)
    const here = await device(account, 'd0', WITH_CLASH)
    const there = await device(account, 'd1', WITH_CLASH)
    expect(here.engine.foreignCopies().map(({ entry }) => entry.name)).toEqual([CLASH])
    expect(await here.engine.unsync()).toBe(1)
    await here.engine.pass(SPACE)
    await there.engine.pass(SPACE)
    expect(await names(account)).toEqual(['Plan.md', 'Ideas.md'])
    expect(here.disk.files.get(`${ROOT}/${CLASH}`)).toBe('theirs\n')
    expect(there.disk.files.get(`${ROOT}/${CLASH}`)).toBe('theirs\n')
    expect(here.engine.foreignCopies()).toEqual([])
    expect(there.engine.foreignCopies()).toEqual([])
  })
  test('a folder of such a name is a folder like any other, and its files are left when it is taken off', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account)
    const there = await device(account, 'd1')
    const [work, named] = [`${ROOT}/Work`, `${ROOT}/Work (conflicted copy 2026-10-05 093612)`]
    here.disk.folders.add(work)
    await here.engine.created(work, true)
    for (const name of ['a.md', 'b.md']) {
      here.disk.files.set(`${work}/${name}`, name)
      await here.engine.created(`${work}/${name}`, false, name)
    }
    await here.engine.moving(work, named, () => here.disk.move(work, named))
    await here.engine.pass(SPACE)
    await there.engine.pass(SPACE)
    expect(there.disk.files.get(`${named}/a.md`)).toBe('a.md')
    await there.engine.removing(`${named}/a.md`, () => Promise.resolve(there.disk.files.delete(`${named}/a.md`)))
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(here.disk.files.has(`${named}/a.md`)).toBe(false)
    expect(await here.engine.unsync()).toBe(1)
    await here.engine.pass(SPACE)
    await there.engine.pass(SPACE)
    expect(await names(account)).toEqual(['Plan.md', 'Ideas.md'])
    expect(here.disk.files.get(`${named}/b.md`)).toBe('b.md')
    expect(there.disk.files.get(`${named}/b.md`)).toBe('b.md')
  })
  test.each(['Orden', 'another program'])('is not what a note renamed to such a name by %s is', async (by) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account)
    const there = await device(account, 'd1')
    const [plan, named] = [`${ROOT}/Plan.md`, `${ROOT}/Offer-LAPTOP-THINKPAD.md`]
    if (by === 'Orden') await here.engine.moving(plan, named, () => here.disk.move(plan, named))
    else {
      await here.disk.move(plan, named)
      await here.engine.moved(plan, named)
    }
    await here.engine.pass(SPACE)
    await there.engine.pass(SPACE)
    expect((await account.view()).entries.find((entry) => entry.id === PLAN)?.name).toBe('Offer-LAPTOP-THINKPAD.md')
    expect(there.disk.files.get(named)).toBe(SEEDED[0]?.text)
  })
})
describe('another program’s unreadable canvas', () => {
  test('is not folded in as an empty plane', async () => {
    const one = await device()
    const path = `${ROOT}/Board.canvas`
    const good = JSON.stringify({
      nodes: [{ id: 'a', type: 'text', text: 'keep me', x: 0, y: 0, width: 100, height: 50 }],
      edges: [],
    })
    await one.disk.typed(path, good)
    await one.engine.created(path, false, good)
    const id = one.engine.entryAt(path)?.id ?? ''
    expect((await noteOf(one.engine, id))?.text()).toContain('keep me')
    await one.disk.typed(path, good.slice(0, -12))
    await one.engine.foreign(path)
    expect((await noteOf(one.engine, id))?.text()).toContain('keep me')
  })
  test('keeps words written into it, and says once that they do not sync', async () => {
    const one = await device()
    const path = `${ROOT}/Board.canvas`
    const good = JSON.stringify({
      nodes: [{ id: 'a', type: 'text', text: 'keep me', x: 0, y: 0, width: 100, height: 50 }],
      edges: [],
    })
    await one.disk.typed(path, good)
    await one.engine.created(path, false, good)
    const id = one.engine.entryAt(path)?.id ?? ''
    const told: string[] = []
    one.engine.on('unsynced', (event) => told.push(event.name))
    for (const prose of ['# Board\n\nprose\n', '# Board\n\nprose\n', '{"title":"x"}']) {
      await one.disk.typed(path, prose)
      await one.engine.foreign(path)
    }
    expect(one.disk.kept).toEqual([
      { path, text: '# Board\n\nprose\n' },
      { path, text: '{"title":"x"}' },
    ])
    expect(told).toEqual(['Board'])
    expect((await noteOf(one.engine, id))?.text()).toContain('keep me')
  })
  test('nor is one emptied for a moment by a save', async () => {
    const one = await device()
    const path = `${ROOT}/Board.canvas`
    const good = JSON.stringify({
      nodes: [{ id: 'a', type: 'text', text: 'keep me', x: 0, y: 0, width: 100, height: 50 }],
      edges: [],
    })
    await one.disk.typed(path, good)
    await one.engine.created(path, false, good)
    const id = one.engine.entryAt(path)?.id ?? ''
    await one.disk.typed(path, '')
    await one.engine.foreign(path)
    expect((await noteOf(one.engine, id))?.text()).toContain('keep me')
  })
})
describe('a note opened through another spelling of its space folder (#2460)', () => {
  test.each([
    ['/var/mobile/Containers/Data/Notes', '/private/var/mobile/Containers/Data/Notes/Plan.md'],
    ['/private/var/mobile/Containers/Data/Notes', '/var/mobile/Containers/Data/Notes/Plan.md'],
    ['/data/data/so.orden.Orden/files/Notes', '/data/user/0/so.orden.Orden/files/Notes/Plan.md'],
    ['/data/user/0/so.orden.Orden/files/Notes', '/data/data/so.orden.Orden/files/Notes/Plan.md'],
    ['C:\\Users\\me\\Notes', '\\\\?\\C:\\Users\\me\\Notes\\Plan.md'],
    ['\\\\?\\C:\\Users\\me\\Notes', 'c:\\Users\\me\\Notes\\Plan.md'],
    ['\\\\server\\share\\Notes', '\\\\?\\UNC\\server\\share\\Notes\\Plan.md'],
  ])('%s holds %s', (root, path) => {
    expect(relative(root, path, false)).toBe('Plan.md')
  })
  test('a folder that only starts alike is still another folder', () => {
    expect(relative('/var/mobile/Notes', '/private/var/mobile/Notes 2/Plan.md', false)).toBeNull()
    expect(relative('/data/data/app/Notes', '/data/user/10/app/Notes/Plan.md', false)).toBeNull()
  })
})
describe('two spaces whose folders differ only in case', () => {
  test('a path belongs to the folder spelled like it where the disk tells case apart', () => {
    expect(relative('/s/Notes', '/s/notes/a.md', false)).toBeNull()
    expect(relative('/s/notes', '/s/notes/a.md', false)).toBe('a.md')
    expect(relative('/s/Notes', '/s/notes/a.md', true)).toBe('a.md')
    expect(relative('/s/notes', '/s/notes/a\\b.md', false)).toBe('a\\b.md')
    expect(relative('C:\\s\\notes', 'C:\\s\\notes\\a\\b.md', true)).toBe('a/b.md')
  })
  test.each([true, false])('and goes to its own, where foldsCase is %s', async (foldsCase) => {
    const one = await device()
    const core = one.engine.core
    ;(core.world as { foldsCase: boolean }).foldsCase = foldsCase
    core.addSpace('shared', '/s/Notes', 'write')
    core.addSpace('private', '/s/notes', 'owner')
    const [shared, kept] = [core.spaces.get('shared'), core.spaces.get('private')]
    for (const space of core.spaces.values()) Object.assign(space, { rootId: 'disk' })
    await one.disk.typed('/s/notes/secret.md', 'private words')
    await one.engine.created('/s/notes/secret.md', false, 'private words')
    expect(one.engine.placed('/s/notes/secret.md')?.space.id).toBe('private')
    expect([...(shared?.entries.values() ?? [])].map((entry) => entry.name)).toEqual([])
    expect(shared?.outbox).toHaveLength(0)
    expect(kept?.outbox).toHaveLength(1)
    await one.disk.typed('/s/Notes/same.md', 'shared words')
    const id = await one.engine.created('/s/Notes/same.md', false, 'shared words')
    await one.engine.removed('/s/notes/same.md')
    expect(shared?.isLive(id ?? '')).toBe(true)
  })
})
test('words that reach an open note are on the disk after the next pass, when its window ended before it saved', async () => {
  const here = await device()
  const live = (await here.engine.hold(PLAN))?.live
  if (!live) throw new Error('the note is not open')
  const there = new Y.Doc()
  Y.applyUpdateV2(there, Y.encodeStateAsUpdateV2(live))
  there.getText(TEXT).insert(0, 'from there ')
  Y.applyUpdateV2(live, Y.encodeStateAsUpdateV2(there), 'room')
  await here.engine.pass(SPACE)
  await here.engine.letGo(PLAN)
  await here.engine.pass(SPACE)
  expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe(`from there ${SEEDED[0]?.text}`)
})
test('notes whose last known words are not proven are asked about in one request', async () => {
  const here = await device()
  const space = here.engine.core.spaces.get(SPACE)!
  for (const entry of space.entries.values()) space.put(entry, { written_hash: '' })
  const asked: string[][] = []
  here.engine.core.world.said = (copies) => {
    asked.push(copies.map(({ id }) => id))
    return Promise.resolve(new Set(copies.map(({ id }) => id)))
  }
  await here.engine.pass(SPACE)
  expect(asked).toEqual([SEEDED.map(({ id }) => id)])
  expect([...space.entries.values()].filter((entry) => !entry.written_hash)).toEqual([])
})
describe('a note the disk will not read', () => {
  async function refusing() {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const one = await device(account, 'd0')
    const desk = await device(account, 'd1')
    const note = SEEDED[0]!
    const path = `${ROOT}/${note.name}`
    const told: string[] = []
    one.engine.on('unsynced', (event) => told.push(event.name))
    const state = { refused: true }
    const look = one.disk.look.bind(one.disk)
    one.disk.look = (at) => (state.refused && at === path ? Promise.resolve({ kind: 'unread' }) : look(at))
    return { one, desk, note: { ...note, name: 'Plan' }, path, told, state }
  }
  test('is not written over by the account when the disk cannot say whether it is there', async () => {
    const { one, desk, note, path } = await refusing()
    const theirs = `caf\u00e9, saved by another program\n${note.text}`
    one.disk.files.set(path, theirs)
    one.disk.exists = () => Promise.resolve(false)
    await desk.disk.typed(path, `${note.text}and the desk wrote this\n`)
    await desk.engine.foreign(path)
    await desk.engine.pass(SPACE)
    await one.engine.pass(SPACE)
    expect(one.disk.files.get(path)).toBe(theirs)
  })
  test('is not written over by the account, and is said to be not syncing if it lasts', async () => {
    const { one, desk, note, path, told, state } = await refusing()
    const theirs = `caf\u00e9, saved by another program\n${note.text}`
    one.disk.files.set(path, theirs)
    await desk.disk.typed(path, `${note.text}and the desk wrote this\n`)
    await desk.engine.foreign(path)
    await desk.engine.pass(SPACE)
    await one.engine.pass(SPACE)
    expect(one.disk.files.get(path)).toBe(theirs)
    expect(one.disk.kept).toEqual([])
    expect(told).toEqual([])
    await one.engine.pass(SPACE)
    await one.engine.pass(SPACE)
    await one.engine.pass(SPACE)
    expect(told).toEqual([note.name])
    state.refused = false
    await one.engine.pass(SPACE)
    const words = (await noteOf(one.engine, note.id))?.text() ?? ''
    expect(words).toContain('saved by another program')
    expect(words).toContain('and the desk wrote this')
    expect(one.disk.files.get(path)).toContain('and the desk wrote this')
    state.refused = true
    for (let pass = 0; pass < 3; pass += 1) await one.engine.foreign(path)
    await one.engine.pass(SPACE)
    expect(told).toEqual([note.name, note.name])
  })
  test('for a moment, the next pass writes what it missed, and nothing is said', async () => {
    const { one, desk, note, path, told, state } = await refusing()
    await desk.disk.typed(path, `${note.text}and the desk wrote this\n`)
    await desk.engine.foreign(path)
    await desk.engine.pass(SPACE)
    await one.engine.pass(SPACE)
    expect(one.disk.files.get(path)).toBe(note.text)
    state.refused = false
    await one.engine.pass(SPACE)
    expect(one.disk.files.get(path)).toContain('and the desk wrote this')
    expect(told).toEqual([])
  })
  test('changed by another program with nothing from the account, it is not "no change"', async () => {
    const { one, note, path, told, state } = await refusing()
    await one.disk.typed(path, `caf\u00e9\n${note.text}`)
    await one.engine.foreign(path)
    for (let pass = 0; pass < 3; pass += 1) await one.engine.pass(SPACE)
    expect(told).toEqual([note.name])
    state.refused = false
    await one.engine.pass(SPACE)
    expect((await noteOf(one.engine, note.id))?.text()).toContain('caf\u00e9')
  })
  test('nor is one that is simply not there taken for one that will not read', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const one = await device(account, 'd0')
    const desk = await device(account, 'd1')
    const note = SEEDED[0]!
    const path = `${ROOT}/${note.name}`
    one.disk.files.delete(path)
    await desk.disk.typed(path, `${note.text}and the desk wrote this\n`)
    await desk.engine.foreign(path)
    await desk.engine.pass(SPACE)
    await one.engine.pass(SPACE)
    expect(one.disk.files.get(path)).toContain('and the desk wrote this')
  })
})
describe('notes pushed together that are larger than one request may carry', () => {
  const MOST_BODY = 8 * 1024 * 1024
  const seeded: Seeded[] = [
    { id: 'b1', name: 'Big 1.md', text: '# Big 1\n' },
    { id: 'b2', name: 'Big 2.md', text: '# Big 2\n' },
    { id: 'b3', name: 'Big 3.md', text: '# Big 3\n' },
    { id: 's1', name: 'Small.md', text: '# Small\n' },
  ]
  async function grown(sizes: Record<string, number>) {
    const account = new ReferenceAccount(new Clock(), seeded)
    const one = await device(account, 'd0', seeded)
    one.refuses = (route, body) => route === 'push' && frame(body).byteLength > MOST_BODY
    for (const note of seeded) {
      const text = `${note.text}${'w'.repeat(sizes[note.id] ?? 10)}\n`
      one.disk.files.set(`${ROOT}/${note.name}`, text)
      await one.engine.foreign(`${ROOT}/${note.name}`)
    }
    await one.engine.pass(SPACE)
    return { account, one }
  }
  test('go in requests the account takes, and every one arrives', async () => {
    const big = 3 * 1024 * 1024
    const { account } = await grown({ b1: big, b2: big, b3: big })
    for (const note of seeded) {
      expect((await textOn(account, note.id)).length).toBeGreaterThan(note.id === 's1' ? 10 : big)
    }
  })
  test('one too large to send is left here, and the rest still arrive', async () => {
    const { account } = await grown({ b1: 9 * 1024 * 1024 })
    expect(await textOn(account, 'b1')).toBe('# Big 1\n')
    for (const id of ['b2', 'b3', 's1']) expect((await textOn(account, id)).length).toBeGreaterThan(10)
  })
})
describe('a note another device renames', () => {
  async function typedAndSaved(engine: Engine, saves: Promise<void>[]) {
    await engine.core.use(async () => {
      const doc = await engine.core.doc(PLAN)
      doc?.write((live) => live.transact(() => live.getText(TEXT).insert(0, 'mk1z '), HERE))
    })
    await overOrHeldUp(engine, () => {
      const saved = engine.pause()
      saves.push(saved)
      return saved
    })
  }
  test('is said to be placed once this device holds it at its new name, so an open note joins it again', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await there.disk.move(`${ROOT}/Plan.md`, `${ROOT}/Renamed.md`)
    await there.engine.moved(`${ROOT}/Plan.md`, `${ROOT}/Renamed.md`)
    await there.engine.pass(SPACE)
    const found: (string | null)[] = []
    here.engine.on('placed', () => {
      found.push(here.engine.entryAt(`${ROOT}/Renamed.md`)?.id ?? null)
    })
    await here.engine.pass(SPACE)
    expect(here.disk.files.has(`${ROOT}/Renamed.md`)).toBe(true)
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((id) => id === PLAN)).toBe(true)
  })
  test.each(['sync', 'the person'])(
    'is written at its new name only, when words typed in it are put on the disk while %s moves its file (lxorb/orden-issues#2530)',
    async (by) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await device(account, 'd0')
      const [from, to] = [`${ROOT}/Plan.md`, `${ROOT}/Renamed.md`]
      const { core } = here.engine
      const saves: Promise<void>[] = []
      const move = here.disk.move.bind(here.disk)
      here.disk.move = async (...args) => {
        await move(...args)
        await typedAndSaved(here.engine, saves)
      }
      if (by === 'sync') {
        const there = await device(account, 'd1')
        await there.disk.move(from, to)
        await there.engine.moved(from, to)
        await there.engine.pass(SPACE)
      } else await here.engine.moving(from, to, () => here.disk.move(from, to))
      await here.engine.pass(SPACE)
      await Promise.all(saves)
      await here.engine.pass(SPACE)
      expect(saves).toHaveLength(1)
      expect([...here.disk.files.keys()].sort()).toEqual([`${ROOT}/Ideas.md`, to])
      expect(here.disk.files.get(to)).toContain('mk1z')
      expect(core.entry(PLAN)?.local_path).toBe('Renamed.md')
    },
  )
  test('or this one is not written again at its old name, when the account takes no words from here (lxorb/orden-issues#2530)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const reader = await device(account, 'd0')
    const { account: talk } = reader.engine.core.world as World
    const ask = talk.ask.bind(talk)
    const [from, to] = [`${ROOT}/Plan.md`, `${ROOT}/Renamed.md`]
    let ended: () => void = () => undefined
    const ending = new Promise<void>((go) => (ended = go))
    const moves: Promise<unknown>[] = []
    talk.ask = async (route, body, space) => {
      if (route !== 'push') return await ask(route, body, space)
      if (!moves.length) {
        await new Promise<void>((moved) => {
          moves.push(
            reader.engine.moving(from, to, async () => {
              await reader.disk.move(from, to)
              moved()
              await ending
            }),
          )
        })
      }
      return { docs: (body as PushRequest).docs.map((doc) => ({ id: doc.id, refused: 'role' })) }
    }
    reader.disk.files.set(from, 'Changed in another editor.\n')
    await reader.engine.foreign(from)
    await reader.engine.pass(SPACE)
    ended()
    await Promise.all(moves)
    await reader.engine.pass(SPACE)
    expect(moves).toHaveLength(1)
    expect([...reader.disk.files.keys()].sort()).toEqual([`${ROOT}/Ideas.md`, to])
    expect(reader.disk.files.get(to)).toBe(SEEDED[0]?.text)
    expect(reader.disk.trashed).toEqual([{ path: to, text: 'Changed in another editor.\n' }])
  })
  test('or deletes comes back with the words typed in it here while sync takes its file (lxorb/orden-issues#2530)', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await there.engine.removing(`${ROOT}/Plan.md`, () => there.disk.remove(`${ROOT}/Plan.md`))
    await there.engine.pass(SPACE)
    const saves: Promise<void>[] = []
    const remove = here.disk.remove.bind(here.disk)
    here.disk.remove = async (...args) => {
      await remove(...args)
      if (!saves.length) await typedAndSaved(here.engine, saves)
    }
    for (let round = 0; round < 3; round += 1) await here.engine.pass(SPACE)
    await Promise.all(saves)
    await there.engine.pass(SPACE)
    expect(saves).toHaveLength(1)
    expect([...here.disk.files.keys()].sort()).toEqual([`${ROOT}/Ideas.md`, `${ROOT}/Plan.md`])
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toContain('mk1z')
    expect(there.disk.files.get(`${ROOT}/Plan.md`)).toContain('mk1z')
  })
})
describe('a note made here that the account already has', () => {
  async function madeTwice(here: string, open = false) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd0')
    await there.disk.typed(`${ROOT}/.Inbox.md`, '- [ ] milk\n')
    await there.engine.created(`${ROOT}/.Inbox.md`, false, '- [ ] milk\n')
    await there.engine.pass(SPACE)
    const made = await device(account, 'd1')
    await made.disk.typed(`${ROOT}/.Inbox.md`, here)
    await made.engine.created(`${ROOT}/.Inbox.md`, false, here)
    const mine = made.engine.entryAt(`${ROOT}/.Inbox.md`)
    const doc = open && mine ? await made.engine.hold(mine.id) : null
    await made.engine.pass(SPACE)
    return { ...made, doc, mine }
  }
  test('is merged into the account’s note and stays on disk with both sides', async () => {
    const here = await madeTwice('- [ ] eggs\n')
    const kept = here.disk.files.get(`${ROOT}/.Inbox.md`)
    expect(kept).toContain('milk')
    expect(kept).toContain('eggs')
  })
  test('open in an editor, waits for the editor to let go, then merges what was typed', async () => {
    const here = await madeTwice('- [ ] eggs\n', true)
    const { doc, mine } = here
    expect(here.disk.files.get(`${ROOT}/.Inbox.md`)).toBe('- [ ] eggs\n')
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(11, '- [ ] bread\n'), HERE)
    await here.disk.typed(`${ROOT}/.Inbox.md`, doc?.text() ?? '')
    await pageSaves(here, `${ROOT}/.Inbox.md`, doc?.text() ?? '')
    const due: string[] = []
    here.engine.on('due', ({ space }) => due.push(space))
    if (mine) await here.engine.letGo(mine.id)
    expect(due).toEqual([SPACE])
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const view = await here.account.view()
    const inboxes = view.entries.filter((one) => one.name.startsWith('.Inbox'))
    expect(inboxes).toHaveLength(1)
    const text = view.texts[inboxes[0]?.id ?? ''] ?? ''
    for (const task of ['milk', 'eggs', 'bread']) expect(text).toContain(task)
    for (const task of ['milk', 'eggs', 'bread']) {
      expect(here.disk.files.get(`${ROOT}/.Inbox.md`)).toContain(task)
    }
  })
  async function twice(here: string) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd0')
    await there.disk.typed(`${ROOT}/.Inbox.md`, '- [ ] milk\n')
    await there.engine.created(`${ROOT}/.Inbox.md`, false, '- [ ] milk\n')
    await there.engine.pass(SPACE)
    const made = await device(account, 'd1')
    await made.disk.typed(`${ROOT}/.Inbox.md`, here)
    await made.engine.created(`${ROOT}/.Inbox.md`, false, here)
    return made
  }
  test('whose file does not read as words is not merged away: it stays on disk with its bytes', async () => {
    const made = await twice('- [ ] eggs\n')
    const latin = new Uint8Array([0x2d, 0x20, 0xe9, 0x0a])
    made.disk.files.delete(`${ROOT}/.Inbox.md`)
    made.disk.bytes.set(`${ROOT}/.Inbox.md`, latin)
    await made.engine.pass(SPACE)
    await made.engine.pass(SPACE)
    expect(made.disk.bytes.get(`${ROOT}/.Inbox.md`)).toEqual(latin)
    expect(made.disk.trashed).toEqual([])
  })
  test('whose file holds words not read in yet waits for them, and then merges them too', async () => {
    const made = await twice('- [ ] eggs\n')
    await made.disk.typed(`${ROOT}/.Inbox.md`, '- [ ] eggs\n- [ ] bread\n')
    await made.engine.pass(SPACE)
    expect(made.disk.files.get(`${ROOT}/.Inbox.md`)).toBe('- [ ] eggs\n- [ ] bread\n')
    await made.engine.foreign(`${ROOT}/.Inbox.md`)
    await made.engine.pass(SPACE)
    await made.engine.pass(SPACE)
    for (const task of ['milk', 'eggs', 'bread']) expect(made.disk.files.get(`${ROOT}/.Inbox.md`)).toContain(task)
    const view = await made.account.view()
    const inboxes = view.entries.filter((one) => one.name.startsWith('.Inbox'))
    expect(inboxes).toHaveLength(1)
    for (const task of ['milk', 'eggs', 'bread']) expect(view.texts[inboxes[0]?.id ?? '']).toContain(task)
  })
  test('stays on disk when the merge changes nothing on the account', async () => {
    const here = await madeTwice('- [ ] milk\n')
    await here.engine.pass(SPACE)
    expect(here.disk.files.get(`${ROOT}/.Inbox.md`)).toContain('milk')
  })
})
describe('a note made here with the words of the account’s, whose answer was lost (lxorb/orden-issues#2069)', () => {
  const SAME = 'the very same words\n'
  async function lostThenTyped(relaunch: boolean) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd0')
    await there.disk.typed(`${ROOT}/Copy.md`, SAME)
    await there.engine.created(`${ROOT}/Copy.md`, false, SAME)
    await there.engine.pass(SPACE)
    const here = await device(account, 'd1')
    await here.disk.typed(`${ROOT}/Copy.md`, SAME)
    await here.engine.created(`${ROOT}/Copy.md`, false, SAME)
    const world = here.engine.core.world as World
    const ask = world.account.ask.bind(world.account)
    let lost = false
    world.account.ask = async (route, body, space) => {
      const answer = await ask(route, body, space)
      if (route !== 'ops' || lost) return answer
      lost = true
      return null
    }
    await here.engine.pass(SPACE)
    expect(lost).toBe(true)
    if (relaunch) await here.launch()
    const met: unknown[] = []
    here.engine.core.events.met = ({ base, held }) => met.push({ base, held })
    const type = async (one: Device, words: string) => {
      const path = `${ROOT}/Copy.md`
      const text = `${one.disk.files.get(path) ?? ''}${words}\n`
      await one.disk.typed(path, text)
      await one.engine.foreign(path)
    }
    await type(here, 'mk611z')
    await type(there, 'mk612z')
    await there.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const view = await account.view()
    const copies = view.entries.filter((one) => one.name.startsWith('Copy'))
    return { met, texts: copies.map((one) => view.texts[one.id] ?? '') }
  }
  test.each([false, true])(
    'sent again, relaunched %s, merges with what both typed, asking nothing',
    async (relaunch) => {
      const { met, texts } = await lostThenTyped(relaunch)
      expect(met).toEqual([{ base: SAME, held: false }])
      expect(texts).toEqual([`${SAME}mk611z\nmk612z\n`])
    },
  )
})
describe('a note with the words of the account’s, deleted and put back before it joined them (lxorb/orden-issues#2084)', () => {
  const SAME = 'the very same words\n'
  const PATH = `${ROOT}/Copy.md`
  async function putBack(when: 'sent' | 'answered') {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await device(account, 'd0')
    await there.disk.typed(PATH, SAME)
    await there.engine.created(PATH, false, SAME)
    await there.engine.pass(SPACE)
    const here = await device(account, 'd1')
    await here.disk.typed(PATH, SAME)
    await here.engine.created(PATH, false, SAME)
    const handle = account.handle.bind(account)
    let first = true
    account.handle = async (asker, route, body) => {
      const reply = await handle(asker, route, body)
      if (route === 'ops' && asker === 'd1' && first) {
        first = false
        if (when === 'sent') await binned()
      }
      return reply
    }
    const binned = async () => {
      await here.disk.remove(PATH)
      await here.engine.removed(PATH, 'trash-1')
    }
    here.unanswered.add('pull')
    await here.engine.pass(SPACE)
    here.unanswered.clear()
    if (when === 'answered') await binned()
    const to = `${ROOT}/Copy 2.md`
    await here.disk.typed(to, SAME)
    expect(await here.engine.restored(to, 'trash-1')).toBe(true)
    for (let round = 0; round < 3; round++) {
      await here.engine.pass(SPACE)
      await there.engine.pass(SPACE)
    }
    const view = await account.view()
    const space = here.engine.core.spaces.get(SPACE)
    const held = [...(space?.entries.values() ?? [])].filter((one) => !one.deleted && one.name.startsWith('Copy'))
    const copies = view.entries.filter((one) => one.name.startsWith('Copy'))
    return { held, copies, texts: copies.map((one) => view.texts[one.id]) }
  }
  test.each(['sent', 'answered'] as const)(
    'when its create was %s, leaves here the notes the account has, each with the words',
    async (when) => {
      const { held, copies, texts } = await putBack(when)
      expect(held.map((one) => one.id).sort()).toEqual(copies.map((one) => one.id).sort())
      expect(texts).toEqual(copies.map(() => SAME))
    },
  )
})
describe('a note the account has started again on a new epoch', () => {
  async function restarted(after: 'refused' | 'answered') {
    const one = await device()
    const world = one.engine.core.world as World
    const ask = world.account.ask.bind(world.account)
    const asked: PullRequest['docs'][number][] = []
    world.account.ask = async (route, body, space) => {
      if (route !== 'pull') return await ask(route, body, space)
      const docs = (body as PullRequest).docs
      asked.push(...docs.filter((doc) => doc.id === PLAN))
      if (asked.length === 1) return { docs: [{ id: PLAN, epoch: 2, epochBase: '' }] }
      if (after === 'refused') {
        return { docs: docs.map((doc): PullAnswer => ({ id: doc.id, refused: 'gone' })) }
      }
      return await ask(route, body, space)
    }
    one.engine.core.wanted(SPACE).set(PLAN, { docSeq: 5, epoch: 1 })
    await one.engine.pass(SPACE)
    return { one, asked }
  }
  test('keeps its words while the account will not yet give the new epoch', async () => {
    const { one } = await restarted('refused')
    const doc = await noteOf(one.engine, PLAN)
    expect(doc?.text()).toBe(SEEDED[0]?.text)
    expect(one.disk.files.get(`${ROOT}/Plan.md`)).toBe(SEEDED[0]?.text)
  })
  test('takes the new epoch whole once the account gives it', async () => {
    const { one, asked } = await restarted('answered')
    expect(asked[1]).toMatchObject({ id: PLAN, epoch: 2 })
    const doc = await noteOf(one.engine, PLAN)
    expect(doc?.epoch).toBe(2)
    expect(doc?.text()).toBe(await textOn(one.account, PLAN))
    expect(one.disk.files.get(`${ROOT}/Plan.md`)).toBe(await textOn(one.account, PLAN))
  })
})
describe('the root a space was last seen in', () => {
  test('is remembered on this device until a look says otherwise, and goes with the space', async () => {
    const made = await device()
    const space = () => {
      const one = made.engine.core.spaces.get(SPACE)
      if (!one) throw new Error('no space')
      return one
    }
    made.engine.core.addSpace('later', '/device/later', 'owner')
    expect(made.engine.core.spaces.get('later')?.rootId, 'not looked at yet').toBeNull()
    for (const rootId of ['drive', UNTOLD_ROOT]) {
      const mark = judgeRoot({}, rootId, 0, 0, true)
      if (!isRoot(mark)) throw new Error('no mark')
      made.engine.core.rootSeen(space(), mark)
      await made.engine.core.commit()
      made.engine.stop()
      await made.launch()
      expect(space().rootId).toBe(rootId)
    }
    made.engine.core.forgetSpace(SPACE)
    await made.engine.core.commit()
    const [meta] = await made.engine.store.read([scan('meta')])
    expect(meta.map((row) => row.key)).not.toContain(rootKey(SPACE))
  })
})
describe('changes from another device to a space whose folder is not there', () => {
  const away = (one: Device) => {
    one.there = false
    const disk = one.disk
    const kept = { write: disk.write.bind(disk), move: disk.move.bind(disk), remove: disk.remove.bind(disk) }
    const exists = disk.exists.bind(disk)
    const refused = () => Promise.reject(new Error(`${ROOT} is not there`))
    disk.write = refused
    disk.move = refused
    disk.remove = refused
    disk.exists = () => Promise.resolve(false)
    return () => {
      one.there = true
      Object.assign(disk, kept, { exists })
    }
  }
  const changedThere = async (account: ReferenceAccount) => {
    const there = await device(account, 'd1')
    for (const [id, name] of [
      [PLAN, 'Plan.md'],
      ['n2', 'Ideas.md'],
    ] as const) {
      const doc = await there.engine.hold(id)
      const live = doc?.live
      live?.transact(() => live.getText(TEXT).insert(0, 'From there. '), HERE)
      await pageSaves(there, `${ROOT}/${name}`, doc?.text() ?? '')
    }
    await there.engine.pass(SPACE)
  }
  const landed = (here: Device) => {
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe(`From there. ${SEEDED[0]?.text ?? ''}`)
    expect(here.disk.files.get(`${ROOT}/Ideas.md`)).toBe(`From there. ${SEEDED[1]?.text ?? ''}`)
  }
  test('are not pulled while it is away, and land once it is back', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    await changedThere(account)
    const back = away(here)
    const from = here.routes.length
    await here.engine.pass(SPACE)
    expect(here.routes.slice(from)).not.toContain('pull')
    expect(here.disk.files.get(`${ROOT}/Plan.md`)).toBe(SEEDED[0]?.text)
    back()
    await here.engine.pass(SPACE)
    landed(here)
  })
  test('whose folder goes while they are written say nothing for each note, and land once it is back', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    await changedThere(account)
    const said: string[] = []
    here.engine.core.events.said = (words) => said.push(words)
    const write = here.disk.write.bind(here.disk)
    here.disk.write = () => {
      here.there = false
      return Promise.reject(new Error(`${ROOT} is not there`))
    }
    await here.engine.pass(SPACE)
    expect(said).toEqual([])
    expect([PLAN, 'n2'].map((id) => here.engine.core.numbers.get(id)?.behind)).toEqual([true, true])
    here.disk.write = write
    here.there = true
    await here.engine.pass(SPACE)
    landed(here)
  })
  test('that cannot be written into a folder that is there are said', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    await changedThere(account)
    const said: string[] = []
    here.engine.core.events.said = (words) => said.push(words)
    here.disk.write = () => Promise.reject(new Error('the disk is full'))
    await here.engine.pass(SPACE)
    expect(said).toHaveLength(2)
    expect(said[0]).toContain('the disk is full')
  })
  test('a delete and a move from there change nothing here while it is away, and are done once it is back', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await there.disk.remove(`${ROOT}/Plan.md`)
    await there.engine.removed(`${ROOT}/Plan.md`)
    await there.disk.move(`${ROOT}/Ideas.md`, `${ROOT}/Thoughts.md`)
    await there.engine.moved(`${ROOT}/Ideas.md`, `${ROOT}/Thoughts.md`)
    await there.engine.pass(SPACE)
    const back = away(here)
    await here.engine.pass(SPACE)
    const space = here.engine.core.spaces.get(SPACE)
    expect(space?.entries.get(PLAN)?.local_path).toBe('Plan.md')
    expect(space?.entries.get('n2')?.local_path).toBe('Ideas.md')
    back()
    await here.engine.pass(SPACE)
    expect([...here.disk.files.keys()].sort()).toEqual([`${ROOT}/Thoughts.md`])
    await here.engine.pass(SPACE)
    expect((await account.view()).entries.map((entry) => entry.name)).toEqual(['Thoughts.md'])
  })
})
describe('a note another device deletes, whose file here does not read as words', () => {
  test('goes to Recently deleted as it is, never removed for good', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await device(account, 'd0')
    const there = await device(account, 'd1')
    await there.disk.remove(`${ROOT}/Plan.md`)
    await there.engine.removed(`${ROOT}/Plan.md`)
    await there.engine.pass(SPACE)
    const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
    here.disk.files.delete(`${ROOT}/Plan.md`)
    here.disk.bytes.set(`${ROOT}/Plan.md`, latin)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(here.disk.trashed.map((gone) => gone.bytes)).toEqual([latin])
  })
})
describe('a note whose create waits to be sent while its file does not read as words (lxorb/orden-issues#2238)', () => {
  const latin = new Uint8Array([0x23, 0x20, 0xe9, 0x0a])
  async function waiting() {
    const here = await device()
    here.online = false
    const at = `${ROOT}/Latin.md`
    await here.disk.writeBytes(at, latin)
    await here.engine.created(at, false)
    here.online = true
    return { here, at, names: async () => (await here.account.view()).entries.map((one) => one.name) }
  }
  test('is not sent as an empty note, and is sent with its words once it reads', async () => {
    const { here, at, names } = await waiting()
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(await names()).not.toContain('Latin.md')
    expect(here.disk.bytes.get(at)).toEqual(latin)
    await here.disk.typed(at, '# Latin, saved again as words\n')
    await here.engine.foreign(at)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    const view = await here.account.view()
    const note = view.entries.find((one) => one.name === 'Latin.md')
    expect(view.texts[note?.id ?? '']).toBe('# Latin, saved again as words\n')
  })
  test('deleted while it waits, never reaches the account', async () => {
    const { here, at, names } = await waiting()
    await here.engine.pass(SPACE)
    await here.disk.remove(at)
    await here.engine.removed(at)
    await here.engine.pass(SPACE)
    await here.engine.pass(SPACE)
    expect(await names()).not.toContain('Latin.md')
    expect(here.engine.core.spaces.get(SPACE)?.outbox).toEqual([])
  })
  test('an empty note that reads as no words is sent as it is', async () => {
    const here = await device()
    const at = `${ROOT}/Empty.md`
    await here.disk.typed(at, '')
    await here.engine.created(at, false)
    await here.engine.pass(SPACE)
    expect((await here.account.view()).entries.map((one) => one.name)).toContain('Empty.md')
  })
})
describe('a note the account refuses as gone is made anew', () => {
  test.each(['typed', 'saved', 'saved by another program'])(
    'with the words %s while that is done (lxorb/orden-issues#2571)',
    async (how) => {
      const account = new ReferenceAccount(new Clock(), SEEDED)
      const here = await device(account, 'd0')
      const makes = async (name: string) => {
        await here.disk.typed(`${ROOT}/${name}`, `${name} words\n`)
        return (await here.engine.created(`${ROOT}/${name}`, false, `${name} words\n`)) ?? ''
      }
      const [first] = [await makes('Alpha.md'), await makes('Beta.md')]
      const { account: asked } = here.engine.core.world as World
      const ask = asked.ask.bind(asked)
      const alpha = `${ROOT}/Alpha.md`
      const outside = how === 'saved by another program'
      let [refused, typed, looks] = [false, false, 0]
      const types = async () => {
        typed = true
        const doc = await here.engine.hold(first)
        doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'TYPED '), HERE)
        if (how === 'saved') await pageSaves(here, alpha, doc?.text() ?? '')
        else await here.engine.flush()
      }
      asked.ask = async (route, body, space) => {
        if (route !== 'ops' || refused) return await ask(route, body, space)
        refused = true
        if (outside) await types()
        const { ops } = body as { ops: { op: string }[] }
        return { results: ops.map(({ op }) => ({ op, refused: 'gone' })), cursor: 2 }
      }
      const look = here.disk.look.bind(here.disk)
      here.disk.look = async (path) => {
        const seen = await look(path)
        if (outside && refused && path === alpha) looks += 1
        if (looks === 2) here.disk.files.set(alpha, 'Alpha.md words\nOUTSIDE\n')
        if (refused && !typed && path.endsWith('Beta.md')) await types()
        return seen
      }
      for (let round = 0; round < 4; round += 1) await here.engine.pass(SPACE)
      expect(typed).toBe(true)
      const { entries, texts } = await account.view()
      const said = Object.fromEntries(entries.map(({ id, name }) => [name, texts[id]]))
      const words = `TYPED Alpha.md words\n${outside ? 'OUTSIDE\n' : ''}`
      expect(said).toMatchObject({ 'Alpha.md': words, 'Beta.md': 'Beta.md words\n' })
      expect(here.disk.files.get(alpha)).toBe(words)
    },
  )
  async function purgedWhileWordsWait(before: (here: Device, file: string) => Promise<void> | void) {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const [here, other] = [await device(account, 'd0'), await device(account, 'd1')]
    await here.engine.pass(SPACE)
    const doc = await here.engine.hold(PLAN)
    doc?.live?.transact(() => doc.live?.getText(TEXT).insert(0, 'TYPED '), HERE)
    await here.engine.flush()
    const words = doc?.text() ?? ''
    const name = here.engine.core.entry(PLAN)?.name ?? ''
    const file = `${ROOT}/${name}`
    await here.engine.letGo(PLAN)
    await before(here, file)
    await other.disk.remove(file)
    await other.engine.removed(file)
    await other.engine.pass(SPACE)
    const { account: asked } = here.engine.core.world as World
    const ask = asked.ask.bind(asked)
    let purged = false
    asked.ask = async (route, body, space) => {
      const answer = await ask(route, body, space)
      if (route === 'feed' && !purged) account.purge(PLAN)
      purged = true
      return answer
    }
    here.routes.length = 0
    for (let round = 0; round < 6; round += 1) await here.engine.pass(SPACE)
    return { here, account, words, name, file }
  }
  test.each(['at its place', 'on its way to another place'])(
    'when it was purged while words waited here, its file %s',
    async (where) => {
      const { here, account, words, name, file } = await purgedWhileWordsWait(async (one, from) => {
        if (where === 'at its place') return
        const entry = one.engine.core.entry(PLAN)
        if (!entry) throw new Error('no such note')
        await one.disk.move(from, `${ROOT}/.orden-moving-a`)
        await one.store.open().write([put('entries', { ...entry, local_path: '.orden-moving-a' })])
        await one.launch()
      })
      const { entries, texts } = await account.view()
      expect(entries.filter((one) => one.name === name).map(({ id }) => texts[id])).toEqual([words])
      expect(here.disk.files.get(file)).toBe(words)
    },
  )
  test('later, and is not asked about at every pass, while its file cannot be read', async () => {
    const { here } = await purgedWhileWordsWait((one, file) => {
      const look = one.disk.look.bind(one.disk)
      one.disk.look = (path) => (path === file ? Promise.resolve({ kind: 'unread' }) : look(path))
    })
    expect(here.engine.core.hasPending(PLAN)).toBe(true)
    expect(here.routes.filter((route) => route === 'push')).toHaveLength(1)
    expect(here.engine.waiting(SPACE)).toBe(false)
  })
})
describe('a change to the disk is written down before it is made (lxorb/orden-issues#2571)', () => {
  const FROM = `${ROOT}/Ideas.md`
  const TO = `${ROOT}/Moved.md`
  async function cutShort(doing: Doing = { t: 'move', from: 'Ideas.md', to: 'Moved.md' }) {
    const here = await device()
    const entry = here.engine.core.spaces.get(SPACE)?.knownAt('Ideas.md')
    if (!entry) throw new Error('no such note')
    const { id } = entry
    const cut: Change[] = [put('meta', { key: doingKey(SPACE, id), value: JSON.stringify(doing) })]
    if (doing.t === 'write') cut.push(put('entries', { ...entry, local_path: '' }))
    await here.store.open().write(cut)
    if (doing.t === 'move') await here.disk.move(FROM, TO)
    return { here, start: () => here.launch(), at: () => here.engine.core.entry(id)?.local_path }
  }
  test('also when it is asked for while the mark of a clean end is taken away', async () => {
    const here = await device()
    const { core } = here.engine
    const space = core.spaces.get(SPACE)
    await core.endedCleanly()
    const did: string[] = []
    const { store } = core
    const [write, cleanExit] = [store.write.bind(store), store.cleanExit.bind(store)]
    store.write = async (changes, lasts) => {
      const wrote = await write(changes, lasts)
      did.push(`written, ${lasts ? 'lasting' : 'not lasting'}`)
      return wrote
    }
    let change: Promise<unknown> | undefined
    store.cleanExit = async (clean) => {
      change = space?.changes('one', { t: 'make', to: 'New' }, () => Promise.resolve(did.push('changed')))
      await cleanExit(clean)
    }
    space?.says({})
    await core.commit()
    await change
    expect(did).toEqual(['written, lasting', 'changed'])
  })
  test('and one cut short whose disk was away at the start is judged before the first rename after it is back', async () => {
    const { here, at, start } = await cutShort()
    here.there = false
    await start()
    expect(at()).toBe('Ideas.md')
    here.there = true
    const space = here.engine.core.spaces.get(SPACE)
    await here.engine.core.ended(space)
    const last = `${ROOT}/Final.md`
    await here.engine.moving(TO, last, () => here.disk.move(TO, last))
    expect(at()).toBe('Final.md')
  })
  test('and one cut short is not judged on an answer that is not sure, and keeps its paths until one is', async () => {
    const { here, at, start } = await cutShort()
    const [exists, look] = [here.disk.exists.bind(here.disk), here.disk.look.bind(here.disk)]
    here.disk.exists = (path) => (path === FROM ? Promise.resolve(true) : exists(path))
    here.disk.look = () => Promise.resolve({ kind: 'unread' })
    await start()
    const space = here.engine.core.spaces.get(SPACE)
    await here.engine.core.ended(space)
    await expect(here.engine.moving(TO, `${ROOT}/Final.md`, () => Promise.resolve())).rejects.toThrow(ChangedSince)
    await expect(here.engine.making(TO, () => Promise.resolve())).rejects.toThrow(ChangedSince)
    await here.engine.created(TO, false, 'words')
    await here.engine.removed(FROM)
    here.disk.exists = exists
    await here.disk.remove(`${ROOT}/Plan.md`)
    const known = space ? [...space.entries.values()] : []
    if (space) await here.engine.missed(space, known, known, [])
    await here.engine.core.ended(space)
    expect(at()).toBe('Ideas.md')
    here.disk.look = look
    await here.engine.core.ended(space)
    expect(at()).toBe('Moved.md')
    expect(space?.doing.size).toBe(0)
  })
  test('and a write cut short whose file says something else is judged before the first rename after the start', async () => {
    const { here, at, start } = await cutShort({ t: 'write', to: 'Ideas.md', hash: 'other' })
    here.disk.files.set(FROM, 'other words')
    await start()
    const last = `${ROOT}/Final.md`
    await here.engine.moving(FROM, last, () => here.disk.move(FROM, last))
    expect(at()).toBe('Final.md')
  })
  test('and words that land after their space was forgotten are not written down', async () => {
    const { core } = (await device()).engine
    core.forgetSpace(SPACE)
    core.landed(PLAN, 'late words')
    await core.commit()
    expect(await core.store.read([scan('written')])).toEqual([[]])
  })
  test('and one cut short in a space whose disk never answers keeps no other space waiting', async () => {
    const { here, at, start } = await cutShort()
    const store = here.store.open()
    await store.write([
      put('spaces', { space_id: 'other', root: '/away', cursor: 0, role: 'owner', store: null }),
      put('meta', rootRow('other', { rootId: 'disk' })),
      put('meta', { key: doingKey('other', ':New'), value: '{"t":"make","to":"New"}' }),
    ])
    const look = here.disk.look.bind(here.disk)
    here.disk.look = (path) => (path.startsWith('/away') ? new Promise(() => undefined) : look(path))
    await start()
    const last = `${ROOT}/Final.md`
    await here.engine.moving(TO, last, () => here.disk.move(TO, last))
    expect(at()).toBe('Final.md')
    await here.engine.making(`${ROOT}/New.md`, () => here.disk.typed(`${ROOT}/New.md`, 'new'))
    await here.engine.removing(last, () => here.disk.remove(last))
    await here.engine.pass(SPACE)
    expect(at()).toBe('')
    expect(here.engine.core.spaces.get('other')?.doing.size).toBe(1)
  })
})
