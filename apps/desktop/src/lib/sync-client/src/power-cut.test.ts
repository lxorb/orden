import { expect, test, vi } from 'vitest'
import { TEXT } from '@orden/rooms'
import { hash32 } from '@orden/sync-core'
import { Clock, type Link, Random, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import * as Y from 'yjs'
import { EngineDevice } from '../test/sim-device'
import { Doc, HERE, MINE } from './docs'
import type { Engine } from './engine'
import { fileOfUpdates } from './kinds'
import type { MemoryDisk } from './memory-disk'
import { pendingOf } from './records'
import { type Change, put, remove, type Rows, type SyncStore, type TableName, TABLES } from './store'
import { ChangedSince } from './world'

const disks = vi.hoisted(() => new Map<string, () => unknown[]>())
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  scanSpace: (root: string) => Promise.resolve(disks.get(root)?.()),
}))
const { scanned } = await import('./watching')
const NEVER = new Promise<never>(() => undefined)
const WRITES = ['write', 'typed', 'keep', 'move', 'remove', 'rmdir', 'mkdir'] as const
const READS = ['read', 'look', 'exists', 'holds', 'folder', 'evicted'] as const
const turn = () => new Promise((resolve) => setTimeout(resolve, 0))
type Act = (...args: unknown[]) => Promise<unknown>

class Power {
  steps: string[] = []
  dead: Device | null = null
  readonly lasting = new Set<string>()
  counting = false
  gone!: () => void
  readonly out = new Promise<void>((resolve) => (this.gone = resolve))
  private count = 0
  private changed = false
  constructor(
    private readonly at: number,
    private readonly afterChange: boolean,
  ) {}
  async step<T>(on: Device, what: string, run: () => Promise<T>): Promise<T> {
    if (this.dead === on) return NEVER
    if (!this.counting) return run()
    this.steps.push(`${on.id} ${what}`)
    if (this.changed || !this.afterChange) this.count += 1
    this.changed = /^(move|write|remove|rmdir)/.test(what)
    if (this.count === this.at) {
      this.dead = on
      this.gone()
      return NEVER
    }
    await on.maybe()
    const done = await run()
    for (const word of on.words()) this.lasting.add(word)
    await on.maybe()
    return done
  }
}
class OnDrive extends EngineDevice {
  protected override world() {
    return { ...super.world(), drives: true, rootIdentity: () => Promise.resolve('disk') }
  }
}
class Device {
  readonly root: string
  private readonly made: EngineDevice
  during: { at: string; run: () => Promise<void> } | null = null
  private done: Promise<unknown> = Promise.resolve()
  acting: { random: Random; run: () => Promise<void> } | null = null
  private act: Promise<void> | null = null
  private readonly landed: Change[][] = []
  private stores!: SyncStore['write']
  constructor(
    readonly id: string,
    private readonly power: Power,
    private readonly account: ReferenceAccount,
  ) {
    this.root = `/sim/${id}`
    this.made = new OnDrive(id, new Clock(), new Random(hash32(id)), SEEDED)
  }
  get disk(): MemoryDisk {
    return this.made.disk
  }
  get running(): boolean {
    return this.made.running
  }
  async start() {
    await this.made.engineNow()
    const { store, disk } = this.made
    const open = store.open.bind(store)
    store.open = () => {
      const opened = open()
      this.stores = (changes) => opened.write(changes)
      this.lands(true)
      return {
        ...opened,
        read: (queries) => (this.power.dead === this ? NEVER : opened.read(queries)),
        write: (changes, lasts = false) => {
          const what = `store ${changes.map((one) => `${one.t} ${one.table}`).join(', ')}`
          return this.power.step(this, what, async () => {
            const made = await opened.write(changes)
            this.lands(lasts)
            await this.meanwhile(what)
            return made
          })
        },
        cleanExit: (clean) => this.power.step(this, `clean ${String(clean)}`, () => opened.cleanExit(clean)),
      }
    }
    const on = disk as unknown as Record<string, Act>
    for (const name of READS) {
      const run = on[name]!.bind(disk)
      on[name] = (...args) => (this.power.dead === this ? NEVER : run(...args))
    }
    for (const name of WRITES) {
      const run = on[name]!.bind(disk)
      on[name] = async (...args) => {
        const what = `${name} ${String(args[0])}`
        await this.meanwhile(what)
        return this.power.step(this, what, () => run(...args))
      }
    }
    disks.set(this.root, () => [
      ...[...disk.folders].filter((path) => path !== this.root).map((path) => ({ path, dir: true, mtime: 0, size: 0 })),
      ...[...disk.files].map(([path, text]) => ({ path, dir: false, mtime: hash32(text), size: text.length })),
    ])
    await this.again()
  }
  private rows<T>(of: <N extends TableName>(table: N, row: Rows[N]) => T): T[] {
    return (Object.keys(TABLES) as TableName[]).flatMap((table) =>
      this.made.store.rows(table).map((row) => of(table, row)),
    )
  }
  private lands(lasts: boolean) {
    if (lasts) this.landed.length = 0
    this.landed.push(this.rows((table, row) => put(table, row) as Change))
  }
  async forgets(random: number) {
    const gone = this.rows((table, row) =>
      remove(table, String((row as unknown as Record<string, unknown>)[TABLES[table].key])),
    )
    await this.stores([...gone, ...(this.landed[random % this.landed.length] ?? [])])
  }
  async maybe() {
    if (!this.acting || this.act || this.acting.random.next() > 0.06) return
    this.act = this.acting.run().finally(() => (this.act = null))
    await Promise.race([this.act, turn()])
  }
  async again() {
    this.acting = this.act = null
    this.during = null
    this.done = Promise.resolve()
    await this.made.crash()
    await this.made.launch()
    await scanned({ engine: await this.engine(), ready: () => true, changed: () => undefined }, this.root)
  }
  async engine(): Promise<Engine> {
    const engine = await this.made.engineNow()
    if (!engine) throw new Error(`${this.id} is not running`)
    return engine
  }
  private async meanwhile(what: string) {
    const { during } = this
    if (!during || !what.includes(during.at)) return
    this.during = null
    this.done = Promise.all([this.done, during.run()])
    await Promise.race([this.done, turn()])
  }
  async pass() {
    const link: Link = (route, body) => (this.power.dead === this ? NEVER : this.account.handle(this.id, route, body))
    await this.made.pass(link)
    if (this.during) throw new Error(`${this.id} never came to ${this.during.at}`)
    await this.done
    await this.act
  }
  async drafts(id: string, words: string, last = false) {
    const engine = await this.engine()
    const doc = engine.core.pinned.has(id) ? engine.core.docs.get(id) : await engine.hold(id)
    const text = doc?.live?.getText(TEXT)
    doc?.live?.transact(() => (last ? text?.insert(text.length, `\n${words}\n`) : text?.insert(0, `${words} `)), HERE)
    await engine.flush()
    this.power.lasting.add(words)
  }
  async types(id: string, words: string, last = false) {
    await this.drafts(id, words, last)
    await this.saves(id)
  }
  private async saves(id: string) {
    const engine = await this.engine()
    const words = engine.core.docs.get(id)?.text()
    const path = this.at(engine, id)
    if (words === undefined || (await this.disk.read(path)) === words) return
    await engine.landing(id, null, words)
    await this.power.step(this, `saves ${id}`, async () => {
      if (this.disk.files.has(this.at(engine, id))) this.disk.files.set(this.at(engine, id), words)
      return Promise.resolve()
    })
    await engine.foreign(this.at(engine, id))
  }
  async closes(id: string) {
    await this.saves(id)
    await (await this.engine()).letGo(id)
  }
  async writes(name: string, text: string) {
    const path = `${this.root}/${name}`
    const wrote = await this.power.step(this, `writes ${name}`, () => {
      const there = this.disk.folderAt(path.slice(0, path.lastIndexOf('/')))
      if (there) this.disk.files.set(path, text)
      return Promise.resolve(there)
    })
    if (wrote) await (await this.engine()).created(path, false, text)
  }
  async renames(id: string, name: string) {
    const engine = await this.engine()
    const [from, to] = [this.at(engine, id), `${this.root}/${name}`]
    await engine.moving(from, to, () => this.disk.move(from, to))
  }
  async anything(random: Random, word: () => string) {
    const engine = await this.engine()
    const pick = <T>(from: readonly T[]) => from[Math.floor(random.next() * from.length)]
    const space = [...engine.core.spaces.values()][0]
    const here = [...(space?.entries.values() ?? [])].filter((one) => space?.isLive(one.id) && one.local_path)
    const folders = here.filter(({ kind }) => kind === 'folder')
    const under = (inside: typeof folders) => {
      const folder = random.next() < 0.4 ? pick(inside) : undefined
      return folder ? `${folder.local_path}/` : ''
    }
    const [one, note, what] = [pick(here), pick(here.filter(({ kind }) => kind === 'note')), random.next()]
    if (what < 0.5 && note) {
      await this.drafts(note.id, word(), this.id === 'd1')
      if (random.next() < 0.6) await this.saves(note.id)
      if (random.next() < 0.6) await this.closes(note.id)
    } else if (what < 0.62) await this.writes(`${under(folders)}${word()}.md`, `${word()}\n`)
    else if (what < 0.68) {
      const path = `${this.root}/${word()}`
      await this.disk.mkdir(path)
      await engine.created(path, true)
    } else if (one) {
      const name = pick(['Alpha', 'Beta', 'Gamma', 'Ideas', 'Plan']) ?? ''
      const into = under(folders.filter((other) => !`${other.local_path}/`.startsWith(`${one.local_path}/`)))
      await this.renames(one.id, `${into}${name}${one.kind === 'folder' ? 'F' : '.md'}`)
    }
  }
  async letsGo() {
    for (const id of [...(await this.engine()).core.pinned]) await this.closes(id)
  }
  async deletes(id: string) {
    const engine = await this.engine()
    const path = this.at(engine, id)
    const text = (await this.disk.read(path)) ?? ''
    await engine.removing(path, () => this.disk.remove(path).then(() => id))
    return async () => {
      await this.disk.typed(path, text)
      await engine.restored(path, id)
    }
  }
  async quits() {
    await this.made.quit()
  }
  private at(engine: Engine, id: string): string {
    return `${this.root}/${engine.core.entry(id)?.local_path ?? ''}`
  }
  words(): string[] {
    const texts = this.made.store
      .rows('docs')
      .map((row) => fileOfUpdates('words', row.confirmed, ...pendingOf(row.pending)))
    return [...this.disk.files.values(), ...texts].flatMap((text) => text.match(/\b[A-Z]{5,}\b/g) ?? [])
  }
  async stands() {
    const { entries, texts, away = [] } = await this.made.view()
    return { entries: entries.map(({ id, name }) => `${id} ${name}`), texts, away, held: this.made.held().length }
  }
  filed() {
    return this.made.filed()
  }
}
async function day(one: Device, two: Device) {
  await two.types('n1', 'REMOTE')
  await two.types('n2', 'SECOND')
  await two.closes('n1')
  await two.closes('n2')
  await two.pass()
  await (await one.engine()).hold('n1')
  one.during = {
    at: 'write /sim/d0/Ideas.md',
    run: async () => {
      await one.types('n1', 'TYPED')
      one.during = { at: 'store put docs', run: () => one.drafts('n1', 'LATER') }
    },
  }
  await one.pass()
  await two.types('n1', 'MEANWHILE', true)
  await two.closes('n1')
  await one.pass()
  await one.closes('n1')
  await two.pass()
  await one.writes('New.md', 'CREATED\n')
  await one.renames('n1', 'Renamed.md')
  await one.renames('n2', 'Thoughts.md')
  await one.pass()
  two.during = {
    at: 'move /sim/d1/Ideas.md',
    run: async () => {
      const said = await two.deletes('n2').catch((error: unknown) => error)
      if (!(said instanceof ChangedSince)) throw new Error('a delete took the note from under its move')
    },
  }
  await two.pass()
  const restores = await two.deletes('n2')
  await two.pass()
  await one.pass()
  await restores()
  await two.pass()
  await one.pass()
  await one.quits()
  await two.quits()
}
const anyDay = (seed: number) => async (one: Device, two: Device) => {
  const random = new Random(seed)
  let nth = 0
  const word = () => {
    nth += 1
    return `QX${[676, 26, 1].map((by) => String.fromCharCode(65 + (Math.floor(nth / by) % 26))).join('')}`
  }
  const acts = (on: Device) => () =>
    on.anything(random, word).catch((error: unknown) => {
      if (!(error instanceof ChangedSince) && !String(error).includes('already')) throw error
    })
  for (let round = 0; round < 10; round += 1) {
    const on = random.next() < 0.5 ? one : two
    for (let more = random.next() * 4; more >= 1; more -= 1) await acts(on)()
    on.acting = { random, run: acts(on) }
    await on.pass()
    on.acting = null
  }
}
async function cut(
  at: number,
  script = day,
  afterChange = false,
  forgets?: number,
): Promise<{ whole: boolean; steps: number; wrong: string[] }> {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const power = new Power(at, afterChange)
  const [one, two] = [new Device('d0', power, account), new Device('d1', power, account)]
  await one.start()
  await two.start()
  power.counting = true
  const whole = await Promise.race([script(one, two).then(() => true), power.out.then(() => false)])
  const steps = power.steps.length
  for (let turns = 0; turns < 3; turns += 1) await turn()
  const { dead } = power
  power.counting = false
  power.dead = null
  if (dead && forgets !== undefined) {
    await dead.forgets(forgets)
    const left = [one, two].flatMap((device) => device.words()).concat(Object.values((await account.view()).texts))
    for (const word of power.lasting) if (!left.some((text) => text.includes(word))) power.lasting.delete(word)
  }
  for (const device of [one, two]) if (device === dead || !device.running) await device.again()
  await one.letsGo()
  await two.letsGo()
  for (const device of [one, two, one, two, one, two, one, two]) await device.pass()
  const wrong: string[] = []
  const said = await account.view()
  const entries = said.entries.map(({ id, name }) => `${id} ${name}`).sort()
  for (const device of [one, two]) {
    const stands = await device.stands()
    if (stands.held) wrong.push(`${device.id} asks`)
    if (stands.entries.sort().join() !== entries.join()) {
      wrong.push(`${device.id} has ${stands.entries.join()}, the account ${entries.join()}`)
    }
    for (const [id, text] of Object.entries(said.texts)) {
      if (stands.texts[id] === text || stands.away.includes(id)) continue
      wrong.push(`${device.id} has ${id} as ${JSON.stringify(stands.texts[id])}, the account ${JSON.stringify(text)}`)
    }
    const { missing, stray } = await device.filed()
    wrong.push(
      ...missing.map((path) => `${device.id} lacks ${path}`),
      ...stray.map((path) => `${device.id} strays ${path}`),
    )
  }
  const all = Object.values(said.texts).join('\n')
  for (const word of power.lasting) {
    const times = all.split(word).length - 1
    if (times !== 1 && !(times === 0 && word === 'SECOND' && !('n2' in said.texts))) {
      wrong.push(`${word} is on the account ${String(times)} times`)
    }
  }
  return {
    whole,
    steps,
    wrong: wrong.map((what) => `cut ${String(at)}, before ${power.steps[steps - 1] ?? ''}: ${what}`),
  }
}
test('a row written down at any moment holds the whole document', () => {
  const [now, changed] = [() => 1, () => undefined]
  const doc = Doc.fresh('n', 'words', 1, 7, now, changed)
  const other = new Y.Doc()
  const steps = [
    () => doc.open().transact((one) => one.doc.getText(TEXT).insert(0, 'typed '), HERE),
    () => {
      other.getText(TEXT).insert(0, 'heard ')
      Y.applyUpdate(doc.open(), Y.encodeStateAsUpdate(other), 'room')
    },
    () => doc.open().transact((one) => one.doc.getText(TEXT).insert(0, 'kept '), MINE),
    () => void doc.flush(),
  ]
  for (const step of steps) {
    step()
    const again = Doc.fromRow(doc.row(), doc.numbers(), 'words', now, changed)
    expect(again.text()).toBe(doc.text())
    expect(again.hasPending).toBe(true)
  }
})
test('in one script of two notes on two devices, power lost before any one write to the store or the disk loses no word that had landed, and both devices and the account end the same (lxorb/orden-issues#2530)', async () => {
  const wrong: string[] = []
  for (let at = 1; ; at += 1) {
    const ended = await cut(at)
    wrong.push(...ended.wrong)
    if (ended.whole) break
  }
  expect(wrong).toEqual([])
}, 60_000)
const [from, count] = [Number(process.env.POWER_FROM ?? 1), Number(process.env.POWER_COUNT ?? 120)]
test(
  'in any order of typing, saving, renaming and syncing, power lost at any point does the same (lxorb/orden-issues#2571)',
  async () => {
    const wrong: string[] = []
    for (const seed of [1379, 11913, 131611, 141346, 311586, ...Array.from({ length: count }, (_, at) => from + at)]) {
      const ended = await cut(1 + (hash32(String(seed)) % 12), anyDay(seed), true, hash32(`${String(seed)} forgets`))
      wrong.push(...ended.wrong.map((one) => `order ${String(seed)}, ${one}`))
    }
    expect(wrong).toEqual([])
  },
  10_000 + count * 1000,
)
