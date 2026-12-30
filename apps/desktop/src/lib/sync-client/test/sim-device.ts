import { ChangedSince } from '@orden/contracts'
import { byPosition, hash32, nameKey, seedPlane, seedUpdate, textops, frame, unframe } from '@orden/sync-core'
import {
  type Action,
  type Answer,
  type Classification,
  type Clock,
  type DeviceAdapter,
  type Held,
  type Link,
  type Options,
  pathsIn,
  type Pick,
  picked,
  type Random,
  type ReferenceAccount,
  type Seeded,
  sha256,
  type View,
} from '@orden/sync-core/sim'
import { readCanvas } from '@orden/markdown/canvas'
import { freePath } from '@orden/markdown/paths'
import { TEXT } from '@orden/rooms'
import * as Y from 'yjs'
import { HERE } from '../src/docs'
import { Engine } from '../src/engine'
import type { Blobs } from '../src/files'
import { away } from '../src/keeping'
import { holdsDocument } from '../src/kinds'
import { MemoryDisk } from '../src/memory-disk'
import { MemoryStore } from '../src/memory-store'
import { Refused } from '../src/transport'
import { firstPass, leftFrom, type LeftKnown } from '../src/migrate'
import { folderOf, hiddenPath, joined, nameOf, type Outboxed, type SpaceState } from '../src/places'
import { firstKey, numbersRow, rootKey, rootOf, rootRow, wantedRow } from '../src/records'
import { type Change, put } from '../src/store'
import type { EntryRow, SpaceRow, World } from '../src/api'
import { filesUnder } from './stepped-device'
import { type Answers, listing, testWorld, through } from './test-world'
export { firstPass, leftFrom, type LeftKnown }
export { rootKey, rootOf, rootRow }

const SPACE = 'sim'
export const movingName = (id: string) => `.orden-moving-${hash32(id).toString(36)}`
export const spaceRow = (space_id: string, root: string, cursor = 0, role = 'owner'): SpaceRow => ({
  space_id,
  root,
  cursor,
  role,
  store: null,
})
export const entryRow = (one: Partial<EntryRow> & { id: string }): EntryRow => {
  const { name = `${one.id}.md`, local_path = name } = one
  const unsaid = { file_key: null, written_hash: null, mtime: null, size: null, deleted: false }
  return { space_id: 's', kind: 'note', parent: null, seq: 1, ...unsaid, ...one, name, local_path }
}
export const spaceRows = (space: string, root: string, cursor = 0): Change[] => [
  put('spaces', spaceRow(space, root, cursor)),
  put('meta', wantedRow(space, new Map())),
  put('meta', { key: firstKey(space), value: 1 }),
]
export const documentRows = (
  entry: EntryRow,
  confirmed: Uint8Array,
  text: string,
  client_id = hash32('device', entry.id),
): Change[] => {
  const { id, seq } = entry
  const confirmed_sv = Y.encodeStateVectorFromUpdateV2(confirmed)
  return [
    put('entries', entry),
    put('docs', { id, epoch: 1, client_id, confirmed, confirmed_sv, pending: null, pending_at: null }),
    put('meta', numbersRow(id, { seq: 1, pulled: seq ?? 0, pending: false, flight: null })),
    put('written', { id, text }),
  ]
}
export const noteRows = (
  space_id: string,
  root: string,
  notes: readonly Seeded[],
  client: (id: string) => number,
): Change[] => [
  ...spaceRows(space_id, root, notes.length),
  ...notes.flatMap(({ id, name, text }, at) =>
    documentRows(entryRow({ id, space_id, name, seq: at + 1 }), seedUpdate(id, 1, text), text, client(id)),
  ),
]
export async function seededStore(device: string, rows: Change[]): Promise<MemoryStore> {
  const store = new MemoryStore(device)
  const seeding = store.open()
  await seeding.write(rows)
  await seeding.cleanExit(true)
  return store
}
function spot(text: string, fraction: number): number {
  let at = Math.max(0, Math.min(text.length, Math.floor(fraction * text.length)))
  while (at < text.length && !/\s/.test(text.charAt(at))) at++
  return at
}
function withWords(text: string, fraction: number, words: string): string {
  if (!text) return words
  const at = spot(text, fraction)
  return `${text.slice(0, at)} ${words}${text.slice(at)}`
}
function withoutWords(text: string, fraction: number, length: number): string {
  const from = spot(text, fraction)
  const to = spot(text, Math.min(1, (from + length) / Math.max(1, text.length)))
  return text.slice(0, from) + text.slice(Math.max(from, to))
}
type Typed = Extract<Action, { t: 'type' | 'cut' | 'drop-paragraph' }>
export function typedOver(text: string, action: Typed): string {
  if (action.t === 'type') return withWords(text, action.at, action.words)
  if (action.t === 'cut') return withoutWords(text, action.at, action.length)
  const blocks = text.split('\n\n')
  const at = Math.min(blocks.length - 1, Math.floor(action.at * blocks.length))
  return blocks.filter((_, index) => index !== at).join('\n\n')
}
const freeIn = (taken: (path: string) => boolean, folder: string, name: string) => freePath(joined(folder, name), taken)
const idsOf = ({ record }: Outboxed) => (record.t === 'op' ? [record.op.id] : [])
const PLATFORMS: World['platform'][] = ['mac', 'windows', 'other']
const SKEWS = [0, 310, -450]
export const form = { few: false }
const keepsFew = (id: string) => Number(id.slice(1)) % 2 === 1
export const engineDevice: Options['device'] = (id, clock, random, seeded) =>
  new EngineDevice(id, clock, random, seeded)
export const skewedDevice: Options['device'] = (id, clock, random, seeded) =>
  new EngineDevice(id, clock, random, seeded, SKEWS[Number(id.slice(1)) % SKEWS.length], false)
export const skewedBrowser: Options['device'] = (id, clock, random, seeded) =>
  new EngineDevice(id, clock, random, seeded, SKEWS[Number(id.slice(1)) % SKEWS.length], keepsFew(id))
export class EngineDevice implements DeviceAdapter {
  readonly disk: MemoryDisk
  store: MemoryStore
  private engine: Engine | null = null
  private link: Link | null = null
  private heldNow: Held[] = []
  private met: Classification[] = []
  running = true
  private left: LeftKnown | null = null
  private arrived = true
  private life = 0
  protected readonly root: string
  private starting: Promise<void>
  constructor(
    readonly id: string,
    private readonly clock: Clock,
    private readonly random: Random,
    seeded: readonly Seeded[],
    private readonly skew = 0,
    private readonly few = form.few && keepsFew(id),
  ) {
    this.disk = new MemoryDisk(PLATFORMS[Number(id.slice(1)) % PLATFORMS.length])
    this.store = new MemoryStore(`device-${id}`)
    this.root = `/sim/${id}`
    this.starting = this.seed(seeded).then(() => this.launchNow())
  }
  private async seed(seeded: readonly Seeded[]) {
    const store = this.store.open()
    for (const { name, text } of seeded) this.disk.files.set(`${this.root}/${name}`, text)
    await store.write(noteRows(SPACE, this.root, seeded, () => 1 + this.random.int(2 ** 31)))
    await store.cleanExit(true)
  }
  protected world(): World {
    return testWorld(this.disk, {
      ...(this.left ? { rootIdentity: () => Promise.resolve('disk'), list: listing(this.disk) } : {}),
      account: {
        ask: async (route, body) => {
          const link = this.link
          if (!link || route === 'prepare') return null
          const reply = await link(route, frame(body))
          if (reply === null) return null
          const value = unframe(reply)
          if (typeof value === 'object' && value !== null && 'refused' in value && typeof value.refused === 'number') {
            const error = (value as { error?: unknown }).error
            throw new Refused(value.refused, typeof error === 'string' ? error : '')
          }
          return this.few && route === 'feed' ? { ...(value as object), index: true } : value
        },
      },
      name: this.id,
      now: () => this.clock.now + this.skew,
      random: () => this.random.next(),
      foldsCase: this.disk.platform !== 'other',
      platform: this.disk.platform,
      lazy: this.few,
    })
  }
  private async launchNow() {
    const engine = await Engine.start(this.world(), this.store.open())
    if (!engine.core.spaces.has(SPACE)) engine.core.addSpace(SPACE, this.root, 'owner')
    this.arrived ||= engine.core.firsts.has(SPACE)
    const met: Classification[] = []
    engine.core.events.met = (one) => met.push(one)
    this.met = met
    this.engine = engine
    await this.refreshHeld()
  }
  async engineNow(): Promise<Engine | null> {
    await this.starting
    return this.running ? this.engine : null
  }
  private async refreshHeld() {
    const engine = this.engine
    if (!engine) return
    await engine.core.use(() => this.readHeld(engine))
  }
  private async readHeld(engine: Engine) {
    const out: Held[] = []
    for (const note of engine.held.notes) {
      const holding = engine.core.held.get(note.id)
      const doc = await engine.core.doc(note.id)
      if (!holding || !doc) continue
      const against = holding.against
      if (against.t === 'moved') {
        const { fileOfUpdates } = await import('../src/kinds')
        out.push({
          id: note.id,
          base: doc.confirmedText(),
          local: doc.text(),
          remote: fileOfUpdates(doc.shape, doc.row().confirmed, against.update),
          times: { local: doc.pendingAt, remote: against.at },
        })
      } else if (against.t !== 'blob') {
        out.push({
          id: note.id,
          base: against.base,
          local: against.local,
          remote: doc.text(),
          times: { local: holding.row.at, remote: doc.pendingAt },
        })
      }
    }
    this.heldNow = out
  }
  private live(engine: Engine) {
    const space = engine.core.spaces.get(SPACE)
    if (!space) return []
    return [...space.shown().entries.values()].filter((entry) => !entry.deleted).sort((a, b) => (a.id < b.id ? -1 : 1))
  }
  private chosen<T extends { id: string }>(engine: Engine, list: readonly T[], pick: Pick): T | undefined {
    const pathOf = pathsIn(this.live(engine))
    return picked(list, pick, ({ id }) => pathOf(id))
  }
  private writable(engine: Engine, pick: Pick): string | null {
    const notes = this.live(engine).filter(
      (entry) =>
        holdsDocument(entry.kind) &&
        engine.core.hasDoc(entry.id) &&
        !engine.core.isHeld(entry.id) &&
        this.pathOf(engine, entry.id) !== null,
    )
    return this.chosen(engine, notes, pick)?.id ?? null
  }
  private pathOf(engine: Engine, id: string | null): string | null {
    if (id === null) return ''
    const path = engine.core.spaces.get(SPACE)?.entries.get(id)?.local_path
    return !path || hiddenPath(path) ? null : path
  }
  private full(path: string): string {
    return path ? `${this.root}/${path}` : this.root
  }
  private taken(engine: Engine, mover?: string): (path: string) => boolean {
    const space = engine.core.spaces.get(SPACE)
    const key = (path: string) => (this.disk.platform === 'other' ? path : nameKey(path))
    return (path) => {
      if (!space) return false
      for (const [id, one] of space.paths()) if (id !== mover && key(one) === key(path)) return true
      for (const one of [...this.disk.files.keys(), ...this.disk.folders])
        if (key(one) === key(this.full(path))) return true
      return false
    }
  }
  async act(action: Action): Promise<void> {
    const engine = await this.engineNow()
    if (!engine || !this.arrived) return
    const life = this.life
    await engine.core.use(() => this.perform(engine, action))
    if (this.life === life) await this.refreshHeld()
  }
  private readonly typed = new Set<string>()
  private async type(engine: Engine, id: string, to: (text: string) => string) {
    const doc = await engine.core.doc(id)
    if (!doc) return
    this.typed.add(id)
    doc.write((live) => {
      const text = live.getText(TEXT)
      const from = text.toJSON()
      const next = to(from)
      if (next !== from) textops(text, from, next, HERE)
    })
  }
  private withNote(engine: Engine, path: string, run: (at: string) => Promise<void>): Promise<void> {
    const { root } = this
    return engine.holding(
      () => this.full(path),
      (at) => run(at.slice(root.length + 1)),
    )
  }
  private async moves(engine: Engine, from: string, to: string) {
    const [was, now] = [this.full(from), this.full(to)]
    await engine
      .moving(was, now, () => this.disk.move(was, now))
      .catch((error: unknown) => {
        if (error instanceof ChangedSince) throw error
      })
  }
  private async perform(engine: Engine, action: Action) {
    switch (action.t) {
      case 'type':
      case 'cut':
      case 'drop-paragraph': {
        const id = this.writable(engine, action.note)
        if (id) await this.type(engine, id, (text) => typedOver(text, action))
        return
      }
      case 'create':
      case 'mkdir': {
        const folders = this.live(engine).filter((entry) => entry.kind === 'folder')
        const folder = action.folder === null ? null : (this.chosen(engine, folders, action.folder)?.id ?? null)
        const at = this.pathOf(engine, folder)
        if (at === null) return
        const path = freeIn(this.taken(engine), at, action.name)
        if (action.t === 'mkdir') {
          await this.disk.mkdir(this.full(path))
          await engine.created(this.full(path), true)
        } else {
          await this.disk.typed(this.full(path), action.words)
          await engine.created(this.full(path), false, action.words)
        }
        return
      }
      case 'rename': {
        const target = this.chosen(engine, this.live(engine), action.target)
        const from = target ? this.pathOf(engine, target.id) : null
        if (!target || !from) return
        await this.withNote(engine, from, async (at) => {
          const taken = this.taken(engine, target.id)
          const wanted = joined(folderOf(at), action.name)
          const to = nameKey(wanted) === nameKey(at) ? wanted : freeIn(taken, folderOf(at), action.name)
          if (to !== at) await this.moves(engine, at, to)
        })
        return
      }
      case 'move': {
        const entries = this.live(engine)
        const target = this.chosen(engine, entries, action.target)
        const folders = entries.filter((entry) => entry.kind === 'folder')
        const parent = action.folder === null ? null : (this.chosen(engine, folders, action.folder)?.id ?? null)
        const there = this.pathOf(engine, parent)
        if (!target || there === null || parent === target.id) return
        const goes = async (into: string) => {
          const from = this.pathOf(engine, target.id)
          if (!from) return
          await this.withNote(engine, from, async (at) => {
            if (into === at || into.startsWith(`${at}/`) || folderOf(at) === into) return
            await this.moves(engine, at, freeIn(this.taken(engine, target.id), into, nameOf(at)))
          })
        }
        await (there ? this.withNote(engine, there, goes) : goes(there))
        return
      }
      case 'delete': {
        const target = this.chosen(engine, this.live(engine), action.target)
        const path = target ? this.pathOf(engine, target.id) : null
        if (!target || !path) return
        await this.withNote(engine, path, (at) =>
          engine.removing(this.full(at), async () => {
            await this.saved(engine)
            const back = await this.trashed(engine, target.id, at)
            await this.disk.remove(this.full(at))
            return back
          }),
        )
        return
      }
      case 'restore': {
        const item = this.thrown(action.id)
        if (!item) return
        this.trash = this.trash.filter((one) => one !== item)
        const back = this.pathOf(engine, item.id)
        if (back !== null && item.accountHeld && (await this.disk.exists(this.full(back)))) {
          await engine.restored(this.full(back), item.back)
          return
        }
        let home = folderOf(item.path)
        for (let up = home; up; up = folderOf(up)) {
          if (!this.disk.folderAt(this.full(up))) home = ''
        }
        const at = freeIn(this.taken(engine), home, nameOf(item.path))
        const moved = (path: string) => `${at}${path.slice(item.path.length)}`
        for (const folder of item.folders) await this.disk.mkdir(this.full(moved(folder)))
        for (const [path, text] of item.files) await this.disk.typed(this.full(moved(path)), text)
        if (await engine.restored(this.full(at), item.back)) return
        for (const folder of item.folders) await engine.created(this.full(moved(folder)), true)
        for (const [path, text] of item.files) {
          await engine.created(this.full(moved(path)), false, text)
        }
        return
      }
      case 'place': {
        const entries = this.live(engine)
        const target = this.chosen(engine, entries, action.target)
        const named = typeof action.target === 'string'
        const folder = target ? this.pathOf(engine, target.parent) : null
        const paths = engine.core.spaces.get(SPACE)?.paths()
        if (!target || folder === null || !paths) return
        const rows = entries
          .filter((entry) => entry.parent === target.parent && entry.id !== target.id)
          .sort((a, b) => (named && !a.pos && !b.pos ? (a.name < b.name ? -1 : 1) : byPosition(a, b)))
        const at = Math.min(rows.length, Math.floor(action.at * (rows.length + 1)))
        rows.splice(at, 0, target)
        const names = rows.map((entry) => nameOf(paths.get(entry.id) ?? ''))
        await engine.arrange(this.full(folder), names, at + 1)
        return
      }
      case 'append-day': {
        const day = this.live(engine).find(
          (entry) => entry.parent === null && nameKey(entry.name) === nameKey(action.name) && holdsDocument(entry.kind),
        )
        if (day) {
          if (engine.core.hasDoc(day.id) && !engine.core.isHeld(day.id)) {
            await this.type(engine, day.id, (text) => (text ? `${text}\n${action.words}` : action.words))
          }
          return
        }
        const path = freeIn(this.taken(engine), '', action.name)
        await this.disk.typed(this.full(path), action.words)
        await engine.created(this.full(path), false, action.words, '')
        return
      }
      case 'edit-file': {
        const id = this.writable(engine, action.note)
        const path = id ? this.pathOf(engine, id) : null
        if (!id || !path) return
        const doc = await engine.core.doc(id)
        if (!doc) return
        const ancestor = (await engine.core.written(id)) ?? doc.text()
        const file = withoutWords(withWords(ancestor, action.at, action.words), 1 - action.at, action.cut)
        await this.disk.typed(this.full(path), file)
        await engine.foreign(this.full(path))
        return
      }
      case 'save':
        await this.saved(engine)
        return
    }
  }
  private bins = 0
  private trash: {
    back: string
    path: string
    id: string
    ids: string[]
    folders: string[]
    files: [string, string][]
    accountHeld: boolean
  }[] = []
  binnedWith(id: string): readonly string[] {
    return this.thrown(id)?.ids ?? []
  }
  private thrown(what: string) {
    return this.trash.filter((one) => one.path === what || one.ids.includes(what)).at(-1)
  }
  private async accountHolds(engine: Engine, id: string): Promise<boolean> {
    const entry = engine.core.entry(id)
    if (!entry || !holdsDocument(entry.kind)) return false
    if (entry.seq === null || engine.core.isHeld(id) || engine.core.hasPending(id)) return false
    const words = await this.disk.read(this.full(entry.local_path))
    return words !== null && (await engine.core.world.digest(words)) === entry.written_hash
  }
  private async trashed(engine: Engine, id: string, path: string): Promise<string> {
    const accountHeld = await this.accountHolds(engine, id)
    const inside = (one: string) => one === path || one.startsWith(`${path}/`)
    const ids = this.live(engine)
      .filter((entry) => {
        const at = this.pathOf(engine, entry.id)
        return entry.id === id || (at !== null && inside(at))
      })
      .map((entry) => entry.id)
    const folders = [...this.disk.folders]
      .map((one) => this.relativeOf(one))
      .filter((one): one is string => one !== null && inside(one))
      .sort((a, b) => a.length - b.length)
    const files = [...this.disk.files]
      .map(([one, text]): [string | null, string] => [this.relativeOf(one), text])
      .filter((one): one is [string, string] => one[0] !== null && inside(one[0]))
    this.bins += 1
    const back = `trash-${String(this.bins)}`
    this.trash.push({ back, path, id, ids, folders, files, accountHeld })
    return back
  }
  private relativeOf(full: string): string | null {
    return full.startsWith(`${this.root}/`) ? full.slice(this.root.length + 1) : null
  }
  async pass(link: Link, told = false): Promise<void> {
    const engine = await this.engineNow()
    if (!engine || this.link) return
    const life = this.life
    this.link = link
    try {
      await this.saved(engine)
      if (this.arrived || (await this.arrives(engine))) await engine.pass(SPACE, told)
    } finally {
      if (this.life === life) {
        this.link = null
        await this.refreshHeld()
      }
    }
  }
  poked(): void {
    const space = this.engine?.core.spaces.get(SPACE)
    space?.newsCame()
  }
  private async arrives({ core }: Engine): Promise<boolean> {
    const space = core.spaces.get(SPACE)
    const passed = !!space && (await core.use(() => firstPass(core, space, this.left))) === true
    if (this.engine?.core !== core) return false
    if (!passed) core.startOver(SPACE)
    await core.commit()
    this.arrived = passed
    return passed
  }
  async signOut(): Promise<void> {
    const engine = await this.engineNow()
    if (!engine) return
    if (this.arrived) {
      await this.saved(engine)
      this.left = (await leftFrom(engine.core))[this.root] ?? null
    }
    await this.quit()
    this.arrived = false
    this.store = new MemoryStore(`device-${this.id}-${String(this.life)}`)
  }
  files(): Record<string, string | null> {
    return filesUnder(this.disk, this.root)
  }
  async owes(): Promise<readonly string[]> {
    const engine = await this.engineNow()
    const space = engine?.core.spaces.get(SPACE)
    if (!engine || !space) return []
    const pathOf = pathsIn(this.live(engine))
    const asked = new Set(space.outbox.flatMap((one) => idsOf(one)))
    return this.live(engine)
      .filter(({ id }) => asked.has(id) || engine.core.hasPending(id) || engine.core.isHeld(id))
      .map(({ id }) => pathOf(id))
  }
  held(): readonly Held[] {
    return this.heldNow
  }
  async answer(id: string, choice: Answer): Promise<void> {
    const engine = await this.engineNow()
    if (!engine) return
    await engine.held.answer(id, choice)
    await this.saved(engine)
    await this.refreshHeld()
  }
  async quit(): Promise<void> {
    const engine = await this.engineNow()
    if (!engine) return
    await this.saved(engine)
    await engine.quit()
    engine.stop()
    this.stopped()
  }
  async crash(): Promise<void> {
    const engine = await this.engineNow()
    engine?.stop()
    this.stopped()
  }
  private async saved(engine: Engine) {
    await engine.pause()
    const typed = [...this.typed]
    this.typed.clear()
    const { project } = await import('../src/project')
    await engine.core.use(async () => {
      const space = engine.core.spaces.get(SPACE)
      for (const id of typed) {
        const entry = space?.entries.get(id)
        const doc = space?.isLive(id) && !engine.core.isHeld(id) ? await engine.core.doc(id) : null
        if (space && entry && doc) await project(engine.core, space, entry, doc)
      }
      await engine.core.commit()
    })
  }
  private stopped() {
    this.typed.clear()
    this.running = false
    this.life += 1
    this.link = null
    this.engine = null
    this.met = []
    this.heldNow = []
  }
  async launch(): Promise<void> {
    if (this.running) return
    this.running = true
    this.starting = this.launchNow()
    await this.starting
  }
  async view(): Promise<View> {
    const engine = await this.engineNow()
    if (!engine) return { entries: [], texts: {} }
    return await engine.core.use(async () => {
      const opened = new Set<string>()
      for (;;) {
        const seen = this.shown(engine, opened)
        if (!Array.isArray(seen)) return seen
        for (const id of seen) {
          opened.add(id)
          await engine.core.doc(id)
        }
      }
    })
  }
  private shown(engine: Engine, opened: ReadonlySet<string>): View | string[] {
    const entries = this.live(engine).map(({ id, kind, parent, name, pos }) => ({
      id,
      kind,
      parent,
      name,
      ...(pos === undefined ? {} : { pos }),
    }))
    const space = engine.core.spaces.get(SPACE)
    const far = entries.filter(({ id }) => {
      const entry = space?.entries.get(id)
      return space && entry && away(space, entry)
    })
    const noted = entries.filter((entry) => holdsDocument(entry.kind) && !far.includes(entry))
    const unsent = [...engine.core.numbers.keys()].filter((id) => engine.core.hasPending(id))
    const ids = [...new Set([...noted.map((entry) => entry.id), ...unsent])]
    const closed = ids.filter((id) => !opened.has(id))
    if (closed.length) return closed
    const texts = Object.fromEntries(ids.map((id) => [id, engine.core.docs.get(id)?.text() ?? '']))
    if (!far.length) return { entries, texts }
    return { entries, texts, away: far.map((entry) => entry.id), heard: space?.row.cursor ?? 0 }
  }
  async filed(): Promise<{ missing: string[]; stray: string[] }> {
    const engine = await this.engineNow()
    const paths = engine?.core.spaces.get(SPACE)?.paths()
    if (!engine || !paths) return { missing: [], stray: [] }
    const { entries, texts, away: far = [] } = await this.view()
    const missing: string[] = []
    for (const { id, kind } of entries) {
      if (far.includes(id)) continue
      const at = this.full(paths.get(id) ?? '')
      const file = await this.disk.read(at)
      const there = kind === 'folder' ? this.disk.folderAt(at) : file === texts[id]
      if (!there)
        missing.push(`${kind} ${id} ${at} local ${engine.core.entry(id)?.local_path ?? '?'} ${JSON.stringify(file)}`)
    }
    const key = (path: string) => (this.disk.platform === 'other' ? path : nameKey(path))
    const known = new Set([this.root, ...[...paths.values()].map((path) => this.full(path))].map(key))
    const stray = [...this.disk.files.keys(), ...this.disk.folders].filter(
      (path) => !known.has(key(path)) && path.startsWith(`${this.root}/`),
    )
    return { missing, stray }
  }
  classified(): Classification[] {
    return this.met.splice(0)
  }
}
export function saidIn(account: ReferenceAccount): NonNullable<World['said']> {
  const history = new Set<string>()
  const note = async () => {
    for (const [id, text] of Object.entries((await account.view()).texts)) history.add(`${id}:${sha256(text)}`)
  }
  const handle = account.handle.bind(account)
  account.handle = async (...asked) => {
    await note()
    const reply = await handle(...asked)
    await note()
    return reply
  }
  return (copies) =>
    Promise.resolve(new Set(copies.filter(({ id, hash }) => history.has(`${id}:${hash}`)).map(({ id }) => id)))
}
export interface FreshDevice {
  engine: Engine
  world: World
  disk: MemoryDisk
  store: MemoryStore
  routes: string[]
  space: () => SpaceState
}
export async function askedThrough(account: Answers, device: string, route: string, body: unknown): Promise<unknown> {
  return unframe(await account.handle(device, route, frame(body as Parameters<typeof frame>[0])))
}
export async function restarted(device: FreshDevice, engine: Engine): Promise<Engine> {
  await engine.core.store.close()
  return Engine.start(device.world, device.store.open())
}
export function feedThrough(account: Answers, device: string, body: unknown): Promise<unknown> {
  return askedThrough(account, device, 'feed', body)
}
export async function drawnDevice(
  path: string,
  written: string,
  hashes: (text: string) => void = () => undefined,
  known = written,
) {
  const name = nameOf(path)
  const entry = entryRow({ id: 'c1', space_id: 'space', kind: name.split('.').at(-1) ?? '', name })
  const seed = seedPlane('c1', 1, readCanvas(known))
  const rows = [...spaceRows('space', folderOf(path), 1), ...documentRows(entry, seed, written)]
  const [store, disk] = [await seededStore('d0', rows), new MemoryDisk()]
  await disk.typed(path, written)
  const world = testWorld(disk)
  const digest = (text: string) => {
    hashes(text)
    return world.digest(text)
  }
  return { engine: await Engine.start({ ...world, digest }, store.open()), disk, world }
}
export async function freshDevice(
  account: Answers,
  id: string,
  files: Record<string, string> = {},
  answers: (route: string, body: unknown) => unknown = () => undefined,
  blobs?: (disk: MemoryDisk) => Blobs,
  spaceId = SPACE,
): Promise<FreshDevice> {
  const few = form.few && id === 'here'
  const root = `/fresh/${id}`
  const disk = new MemoryDisk()
  disk.folders.add(root)
  for (const [path, text] of Object.entries(files)) await disk.typed(`${root}/${path}`, text)
  const store = new MemoryStore(`fresh-${id}`)
  const routes: string[] = []
  const world = testWorld(disk, {
    account: {
      ask: async (route, body, space) => {
        routes.push(route)
        if (route === 'prepare') return {}
        const answered = await answers(route, body)
        const reply = answered === undefined ? await through(account, id).ask(route, body, space) : answered
        return few && route === 'feed' && reply ? { ...reply, index: true } : reply
      },
    },
    name: id,
    ...(blobs ? { blobs: blobs(disk) } : {}),
    rootIdentity: () => Promise.resolve('disk'),
    list: listing(disk),
    lazy: few,
  })
  const engine = await Engine.start(world, store.open())
  engine.core.addSpace(spaceId, root, 'owner')
  await engine.core.commit()
  const space = () => {
    const found = engine.core.spaces.get(spaceId)
    if (!found) throw new Error('the space is gone')
    return found
  }
  return { engine, world, disk, store, routes, space }
}
