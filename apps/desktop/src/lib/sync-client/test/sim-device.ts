import { ChangedSince } from '@orden/contracts'
import { byPosition, nameKey, seedUpdate, textops, frame, unframe } from '@orden/sync-core'
import {
  type Action,
  type Answer,
  type Classification,
  type Clock,
  type DeviceAdapter,
  type Held,
  type Link,
  type Options,
  type Pick,
  type Random,
  type ReferenceAccount,
  type Seeded,
  sha256,
  type View,
} from '@orden/sync-core/sim'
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
import { folderOf, joined, nameOf, type SpaceState } from '../src/places'
import { firstKey, numbersRow, wantedRow } from '../src/records'
import { put, type Change } from '../src/store'
import type { World } from '../src/api'
export { firstPass, mirrorsFrom, type V1Space } from '../src/migrate'

const SPACE = 'sim'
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
function freeIn(taken: (path: string) => boolean, folder: string, name: string): string {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''
  for (let counter = 1; ; counter += 1) {
    const candidate = counter === 1 ? name : `${stem} ${String(counter)}${extension}`
    const path = joined(folder, candidate)
    if (!taken(path)) return path
  }
}
const PLATFORMS: World['platform'][] = ['mac', 'windows', 'other']
const SKEWS = [0, 310, -450]
export const engineDevice: Options['device'] = (id, clock, random, seeded) =>
  new EngineDevice(id, clock, random, seeded)
export const skewedDevice: Options['device'] = (id, clock, random, seeded) =>
  new EngineDevice(id, clock, random, seeded, SKEWS[Number(id.slice(1)) % SKEWS.length])
export class EngineDevice implements DeviceAdapter {
  readonly disk: MemoryDisk
  readonly store: MemoryStore
  private engine: Engine | null = null
  private link: Link | null = null
  private heldNow: Held[] = []
  running = true
  private life = 0
  protected readonly root: string
  private starting: Promise<void>
  constructor(
    readonly id: string,
    private readonly clock: Clock,
    private readonly random: Random,
    seeded: readonly Seeded[],
    private readonly skew = 0,
    private readonly few = false,
  ) {
    this.disk = new MemoryDisk(PLATFORMS[Number(id.slice(1)) % PLATFORMS.length])
    this.store = new MemoryStore(`device-${id}`)
    this.root = `/sim/${id}`
    this.starting = this.seed(seeded).then(() => this.launchNow())
  }
  private async seed(seeded: readonly Seeded[]) {
    const store = this.store.open()
    const changes: Change[] = [
      put('spaces', {
        space_id: SPACE,
        root: this.root,
        cursor: seeded.length,
        role: 'owner',
        store: null,
      }),
      put('meta', wantedRow(SPACE, new Map())),
      put('meta', { key: firstKey(SPACE), value: 1 }),
    ]
    seeded.forEach((note, index) => {
      const confirmed = seedUpdate(note.id, 1, note.text)
      changes.push(
        put('entries', {
          id: note.id,
          space_id: SPACE,
          kind: 'note',
          parent: null,
          name: note.name,
          local_path: note.name,
          file_key: null,
          written_hash: null,
          mtime: null,
          size: null,
          seq: index + 1,
          deleted: false,
        }),
        put('docs', {
          id: note.id,
          epoch: 1,
          client_id: 1 + this.random.int(2 ** 31),
          confirmed,
          confirmed_sv: Y.encodeStateVectorFromUpdateV2(confirmed),
          pending: null,
          pending_at: null,
        }),
        put('meta', numbersRow(note.id, { seq: 1, pulled: index + 1, pending: false, flight: null })),
        put('written', { id: note.id, text: note.text }),
      )
      this.disk.files.set(`${this.root}/${note.name}`, note.text)
    })
    await store.write(changes)
    await store.cleanExit(true)
  }
  protected world(): World {
    return {
      disk: this.disk,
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
      digest: (text) => Promise.resolve(sha256(text)),
      join: (root, path) => `${root}/${path}`,
      foldsCase: this.disk.platform !== 'other',
      platform: this.disk.platform,
      lazy: this.few,
    }
  }
  private async launchNow() {
    this.engine = await Engine.start(this.world(), this.store.open())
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
  private chosen<T>(list: readonly T[], pick: Pick): T | undefined {
    return list[Math.min(list.length - 1, Math.floor(pick * list.length))]
  }
  private writable(engine: Engine, pick: Pick): string | null {
    const notes = this.live(engine).filter(
      (entry) =>
        holdsDocument(entry.kind) &&
        engine.core.hasDoc(entry.id) &&
        !engine.core.isHeld(entry.id) &&
        this.pathOf(engine, entry.id) !== null,
    )
    return this.chosen(notes, pick)?.id ?? null
  }
  private pathOf(engine: Engine, id: string | null): string | null {
    if (id === null) return ''
    const path = engine.core.spaces.get(SPACE)?.entries.get(id)?.local_path
    return path === undefined || path === '' ? null : path
  }
  private full(path: string): string {
    return path ? `${this.root}/${path}` : this.root
  }
  private taken(engine: Engine): (path: string) => boolean {
    const space = engine.core.spaces.get(SPACE)
    const key = (path: string) => (this.disk.platform === 'other' ? path : nameKey(path))
    return (path) => {
      if (!space) return false
      for (const one of space.paths().values()) if (key(one) === key(path)) return true
      for (const one of [...this.disk.files.keys(), ...this.disk.folders])
        if (key(one) === key(this.full(path))) return true
      return false
    }
  }
  async act(action: Action): Promise<void> {
    const engine = await this.engineNow()
    if (!engine) return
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
  private async perform(engine: Engine, action: Action) {
    switch (action.t) {
      case 'type': {
        const id = this.writable(engine, action.note)
        if (id) await this.type(engine, id, (text) => withWords(text, action.at, action.words))
        return
      }
      case 'cut': {
        const id = this.writable(engine, action.note)
        if (id) await this.type(engine, id, (text) => withoutWords(text, action.at, action.length))
        return
      }
      case 'drop-paragraph': {
        const id = this.writable(engine, action.note)
        if (!id) return
        await this.type(engine, id, (text) => {
          const blocks = text.split('\n\n')
          const at = Math.min(blocks.length - 1, Math.floor(action.at * blocks.length))
          return blocks.filter((_, index) => index !== at).join('\n\n')
        })
        return
      }
      case 'create':
      case 'mkdir': {
        const folders = this.live(engine).filter((entry) => entry.kind === 'folder')
        const folder = action.folder === null ? null : (this.chosen(folders, action.folder)?.id ?? null)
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
        const target = this.chosen(this.live(engine), action.target)
        const from = target ? this.pathOf(engine, target.id) : null
        if (!target || !from) return
        const taken = this.taken(engine)
        const wanted = joined(folderOf(from), action.name)
        const to = nameKey(wanted) === nameKey(from) ? wanted : freeIn(taken, folderOf(from), action.name)
        if (to === from) return
        await engine
          .moving(this.full(from), this.full(to), () => this.disk.move(this.full(from), this.full(to)))
          .catch(() => undefined)
        return
      }
      case 'move': {
        const entries = this.live(engine)
        const target = this.chosen(entries, action.target)
        const folders = entries.filter((entry) => entry.kind === 'folder')
        const parent = action.folder === null ? null : (this.chosen(folders, action.folder)?.id ?? null)
        const from = target ? this.pathOf(engine, target.id) : null
        const into = this.pathOf(engine, parent)
        if (!target || !from || into === null || parent === target.id) return
        if (into === from || into.startsWith(`${from}/`)) return
        if (folderOf(from) === into) return
        const to = freeIn(this.taken(engine), into, nameOf(from))
        await engine
          .moving(this.full(from), this.full(to), () => this.disk.move(this.full(from), this.full(to)))
          .catch(() => undefined)
        return
      }
      case 'delete': {
        const target = this.chosen(this.live(engine), action.target)
        const path = target ? this.pathOf(engine, target.id) : null
        if (!target || !path) return
        await engine
          .removing(this.full(path), async () => {
            await this.saved(engine)
            const back = await this.trashed(engine, target.id, path)
            await this.disk.remove(this.full(path))
            return back
          })
          .catch((error: unknown) => {
            if (!(error instanceof ChangedSince)) throw error
          })
        return
      }
      case 'restore': {
        const item = this.trash.filter((one) => one.ids.includes(action.id)).at(-1)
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
        const target = this.chosen(entries, action.target)
        const folder = target ? this.pathOf(engine, target.parent) : null
        const paths = engine.core.spaces.get(SPACE)?.paths()
        if (!target || folder === null || !paths) return
        const rows = entries
          .filter((entry) => entry.parent === target.parent && entry.id !== target.id)
          .sort(byPosition)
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
  private binned = 0
  private trash: {
    back: string
    path: string
    id: string
    ids: string[]
    folders: string[]
    files: [string, string][]
    accountHeld: boolean
  }[] = []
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
    this.binned += 1
    const back = `trash-${String(this.binned)}`
    this.trash.push({ back, path, id, ids, folders, files, accountHeld })
    return back
  }
  private relativeOf(full: string): string | null {
    return full.startsWith(`${this.root}/`) ? full.slice(this.root.length + 1) : null
  }
  async pass(link: Link): Promise<void> {
    const engine = await this.engineNow()
    if (!engine || this.link) return
    const life = this.life
    this.link = link
    try {
      await this.saved(engine)
      await engine.pass(SPACE)
    } finally {
      if (this.life === life) {
        this.link = null
        await this.refreshHeld()
      }
    }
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
      const entries = this.live(engine).map(({ id, kind, parent, name, pos }) => ({
        id,
        kind,
        parent,
        name,
        ...(pos === undefined ? {} : { pos }),
      }))
      const texts: Record<string, string> = {}
      const space = engine.core.spaces.get(SPACE)
      const kept = (id: string) => {
        const entry = space?.entries.get(id)
        return !space || !entry || !away(space, entry)
      }
      for (const entry of entries) {
        if (!holdsDocument(entry.kind) || !kept(entry.id)) continue
        texts[entry.id] = (await engine.core.doc(entry.id))?.text() ?? ''
      }
      for (const id of engine.core.numbers.keys()) {
        if (id in texts || !engine.core.hasPending(id)) continue
        texts[id] = (await engine.core.doc(id))?.text() ?? ''
      }
      const far = entries.filter((entry) => !kept(entry.id)).map((entry) => entry.id)
      return far.length ? { entries, texts, away: far } : { entries, texts }
    })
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
    const engine = this.engine
    if (!engine) return []
    return engine.core.classified.splice(0)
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
export async function askedThrough(
  account: { handle(device: string, route: string, body: Uint8Array): Promise<Uint8Array> },
  device: string,
  route: string,
  body: unknown,
): Promise<unknown> {
  return unframe(await account.handle(device, route, frame(body as Parameters<typeof frame>[0])))
}
export async function restarted(device: FreshDevice, engine: Engine): Promise<Engine> {
  await engine.core.store.close()
  return Engine.start(device.world, device.store.open())
}
export function feedThrough(
  account: { handle(device: string, route: string, body: Uint8Array): Promise<Uint8Array> },
  device: string,
  body: unknown,
): Promise<unknown> {
  return askedThrough(account, device, 'feed', body)
}
export async function freshDevice(
  account: { handle(device: string, route: string, body: Uint8Array): Promise<Uint8Array> },
  id: string,
  files: Record<string, string> = {},
  answers: (route: string, body: unknown) => unknown = () => undefined,
  blobs?: (disk: MemoryDisk) => Blobs,
  spaceId = SPACE,
): Promise<FreshDevice> {
  const root = `/fresh/${id}`
  const disk = new MemoryDisk()
  disk.folders.add(root)
  for (const [path, text] of Object.entries(files)) await disk.typed(`${root}/${path}`, text)
  const store = new MemoryStore(`fresh-${id}`)
  const routes: string[] = []
  const world: World = {
    disk,
    account: {
      ask: async (route, body) => {
        routes.push(route)
        if (route === 'prepare') return {}
        const answered = answers(route, body)
        if (answered !== undefined) return answered
        return unframe(await account.handle(id, route, frame(body)))
      },
    },
    name: id,
    now: () => 1000,
    random: Math.random,
    digest: (text) => Promise.resolve(sha256(text)),
    join: (base, path) => `${base}/${path}`,
    foldsCase: true,
    platform: 'other',
    ...(blobs ? { blobs: blobs(disk) } : {}),
    rootIdentity: () => Promise.resolve('disk'),
    list: (at) => {
      const listed: { path: string; dir: boolean }[] = []
      for (const folder of disk.folders) {
        if (folder.startsWith(`${at}/`)) listed.push({ path: folder.slice(at.length + 1), dir: true })
      }
      for (const file of [...disk.files.keys(), ...disk.bytes.keys()]) {
        if (file.startsWith(`${at}/`)) listed.push({ path: file.slice(at.length + 1), dir: false })
      }
      return Promise.resolve(listed)
    },
  }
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
