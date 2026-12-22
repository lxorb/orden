import { metaOf, metaPatchOf, patched, sameMeta, type ItemMeta, type MetaPatch } from '@orden/sync-core'
import {
  insideItsSpace,
  movedTo,
  relativeTo,
  within,
  joinPath,
  isRecord,
  type Folded,
  spacesOf,
  Kept,
  KeptBySpace,
  without,
  withOrWithout,
} from '../../platform/src/api'
import { carriedKeys, type Moving, moving, rekeyed } from '../../file-ops/src/api'

export const STORAGE_KEY = 'orden:item-meta'
const BURIED_KEY = 'orden:item-meta-buried'
const MOST_BURIED = 200
export interface Describing {
  describedIn(root: string): Readonly<Record<string, ItemMeta>> | null
  describe(root: string, patches: Readonly<Record<string, MetaPatch>>): Promise<string[] | null>
}
interface Held extends Folded {
  items: Record<string, ItemMeta>
  unsent: Record<string, MetaPatch>
  adopted: boolean
  moved: boolean
}
function itemsOf(value: unknown): Record<string, ItemMeta> {
  if (!isRecord(value)) return {}
  const out: Record<string, ItemMeta> = {}
  for (const [path, one] of Object.entries(value)) {
    const meta = insideItsSpace(path) ? metaOf(one) : null
    if (meta && Object.keys(meta).length) out[path] = meta
  }
  return out
}
function patchesOf(value: unknown): Record<string, MetaPatch> {
  if (!isRecord(value)) return {}
  const out: Record<string, MetaPatch> = {}
  for (const [path, one] of Object.entries(value)) {
    const patch = insideItsSpace(path) ? metaPatchOf(one) : null
    if (patch) out[path] = patch
  }
  return out
}
function read(saved: unknown): Record<string, Held> {
  return spacesOf(saved, (one) => ({
    items: itemsOf(one.items),
    unsent: patchesOf(one.unsent),
    adopted: one.adopted === true,
    moved: one.moved === true,
  }))
}
function whole(meta: ItemMeta): MetaPatch {
  return { ...meta }
}
function merged(one: MetaPatch | undefined, other: MetaPatch): MetaPatch {
  return { ...one, ...other }
}
type Buried = Record<string, Record<string, ItemMeta>>
function buriedOf(saved: unknown): Buried {
  if (!isRecord(saved)) return {}
  const out: Buried = {}
  for (const [back, items] of Object.entries(saved)) {
    if (!isRecord(items)) continue
    const kept: Record<string, ItemMeta> = {}
    for (const [at, one] of Object.entries(items)) {
      const meta = at === '' || insideItsSpace(at) ? metaOf(one) : null
      if (meta && Object.keys(meta).length) kept[at] = meta
    }
    if (Object.keys(kept).length) out[back] = kept
  }
  return out
}
function itemsUnder(items: Record<string, ItemMeta>, at: string, root: string) {
  const out: Record<string, ItemMeta> = {}
  for (const [path, meta] of Object.entries(items)) {
    const rest = within(at, path, root)
    if (rest !== null) out[rest] = meta
  }
  return out
}
const EMPTY: Held = { items: {}, unsent: {}, adopted: false, moved: false, account: null }
export class ItemMetaStore extends KeptBySpace<Held> {
  private buried = new Kept(BURIED_KEY, buriedOf)
  private describing: Describing | null = null
  private hearing: ((path: string) => void)[] = []
  constructor(private readonly rootOf: (path: string | null) => string | null) {
    super(STORAGE_KEY, read, EMPTY)
  }
  itemsOf(root: string): Record<string, ItemMeta> {
    return this.held(root).items
  }
  of(path: string, root = this.rootOf(path)): ItemMeta | null {
    if (root === null) return null
    return this.held(root).items[relativeTo(root, path)] ?? null
  }
  override valueOf(path: string, key: string, root = this.rootOf(path)): string | null {
    return this.of(path, root)?.[key] ?? null
  }
  movedFromText(root: string): boolean {
    return this.held(root).moved
  }
  markMoved(root: string) {
    this.alter(root, (held) => ({ ...held, moved: true }))
  }
  set(path: string, patch: MetaPatch, root = this.rootOf(path)): void {
    if (root === null) return
    const at = relativeTo(root, path)
    if (!insideItsSpace(at)) return
    this.setMany(root, { [at]: patch })
  }
  setMany(root: string, patches: Readonly<Record<string, MetaPatch>>): void {
    let touched: string[] = []
    this.alter(root, (held) => {
      let { items, unsent } = held
      touched = []
      for (const [at, patch] of Object.entries(patches)) {
        const next = patched(items[at], patch)
        if (sameMeta(next, items[at])) continue
        touched.push(at)
        items = withOrWithout(items, at, next ?? null)
        unsent = { ...unsent, [at]: merged(unsent[at], patch) }
      }
      return touched.length ? { ...held, items, unsent } : held
    })
    if (!touched.length) return
    this.told(root, touched)
    this.soon(root)
  }
  hear(heard: (path: string) => void): () => void {
    this.hearing = [...this.hearing, heard]
    return () => {
      this.hearing = this.hearing.filter((one) => one !== heard)
    }
  }
  private told(root: string, paths: readonly string[]) {
    for (const at of paths) for (const heard of this.hearing) heard(joinPath(root, at))
  }
  describes(root: string): boolean {
    return (this.describing?.describedIn(root) ?? null) !== null
  }
  describeBy(describing: Describing): () => void {
    this.describing = describing
    return () => {
      if (this.describing === describing) this.describing = null
    }
  }
  async fromEngine(root: string): Promise<void> {
    if (!this.describes(root)) return
    this.alter(root, (held) => {
      if (held.adopted) return held
      const unsent = { ...held.unsent }
      for (const [at, meta] of Object.entries(held.items)) {
        unsent[at] = merged(whole(meta), unsent[at] ?? {})
      }
      return { ...held, unsent, adopted: true }
    })
    await this.push(root)
    const heard = this.describing?.describedIn(root) ?? null
    if (heard === null) return
    let changed: string[] = []
    this.alter(root, (held) => {
      let items: Record<string, ItemMeta> = { ...heard }
      for (const [at, patch] of Object.entries(held.unsent)) {
        items = withOrWithout(items, at, patched(items[at], patch) ?? null)
      }
      changed = Object.keys({ ...held.items, ...items }).filter((at) => !sameMeta(held.items[at], items[at]))
      return changed.length ? { ...held, items } : held
    })
    this.told(root, changed)
  }
  protected async push(root: string): Promise<void> {
    const describing = this.describing
    const held = this.held(root)
    const waiting = Object.entries(held.unsent)
    if (!describing || !held.adopted || !waiting.length) return
    const left = await describing.describe(root, Object.fromEntries(waiting))
    if (left === null) return
    const sent = Object.fromEntries(waiting.filter(([at]) => !left.includes(at)))
    this.alter(root, (after) => ({
      ...after,
      unsent: Object.fromEntries(
        Object.entries(after.unsent).filter(([at, patch]) => JSON.stringify(sent[at]) !== JSON.stringify(patch)),
      ),
    }))
  }
  moved(from: string, to: string, root = this.rootOf(from), into: string | null = root) {
    if (root === null || from === to) return
    const move = moving(from, to, root, into)
    if (!move.was) return
    if (move.across) {
      this.carry(move)
      return
    }
    let landed: string[] = []
    this.alter(root, (held) => {
      landed = Object.keys(carriedKeys(held.items, move).went)
      return { ...held, items: rekeyed(held.items, move), unsent: rekeyed(held.unsent, move) }
    })
    this.told(root, landed)
  }
  copied(from: string, to: string): void {
    const root = this.rootOf(from)
    const there = this.rootOf(to)
    if (root === null || there === null) return
    const was = relativeTo(root, from)
    const now = relativeTo(there, to)
    if (!was || !now) return
    const patches: Record<string, MetaPatch> = {}
    for (const [path, meta] of Object.entries(this.itemsOf(root))) {
      const landed = movedTo(path, was, now, root)
      if (landed !== null) patches[landed] = whole(meta)
    }
    this.setMany(there, patches)
  }
  private carry(move: Moving) {
    let went: Record<string, ItemMeta> = {}
    this.alter(move.root, (held) => {
      const items = carriedKeys(held.items, move)
      went = items.went
      return { ...held, items: items.left, unsent: carriedKeys(held.unsent, move).left }
    })
    if (!Object.keys(went).length) return
    this.alter(move.there, (held) => ({
      ...held,
      items: { ...held.items, ...went },
      unsent: { ...held.unsent, ...went },
    }))
    this.told(move.there, Object.keys(went))
    this.soon(move.there)
  }
  gone(path: string, root = this.rootOf(path), back?: string) {
    if (root === null) return
    const at = relativeTo(root, path)
    if (!at) return
    const kept = <T>(map: Record<string, T>) =>
      Object.fromEntries(Object.entries(map).filter(([one]) => within(at, one, root) === null))
    let under: Record<string, ItemMeta> = {}
    this.alter(root, (held) => {
      under = itemsUnder(held.items, at, root)
      return { ...held, items: kept(held.items), unsent: kept(held.unsent) }
    })
    if (back) this.bury(back, under)
  }
  cameBack(path: string, root = this.rootOf(path), back?: string) {
    if (root === null || !back) return
    this.buried.reread()
    const items = this.buried.value[back]
    if (!items) return
    const at = relativeTo(root, path)
    if (!at) return
    const patches: Record<string, MetaPatch> = {}
    for (const [rest, meta] of Object.entries(items)) {
      const landed = rest ? `${at}/${rest}` : at
      if (insideItsSpace(landed) && !this.itemsOf(root)[landed]) patches[landed] = whole(meta)
    }
    this.buried.change((buried) => without(buried, back))
    this.setMany(root, patches)
  }
  private bury(back: string, items: Record<string, ItemMeta>) {
    if (!Object.keys(items).length) return
    this.buried.change((buried) =>
      Object.fromEntries(Object.entries({ ...without(buried, back), [back]: items }).slice(-MOST_BURIED)),
    )
  }
}
