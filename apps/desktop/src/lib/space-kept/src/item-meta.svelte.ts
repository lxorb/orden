import { metaOf, metaPatchOf, patched, sameMeta, type ItemMeta, type MetaPatch } from '@orden/sync-core'
import {
  insideItsSpace,
  movedTo,
  relativeTo,
  joinPath,
  isRecord,
  type Folded,
  spacesOf,
  withOrWithout,
} from '../../platform/src/api'
import { landed, parted } from '../../file-ops/src/api'
import { KeptByPath } from './by-path'

const STORAGE_KEY = 'orden:item-meta'
export interface Describing {
  describedIn(root: string): Readonly<Record<string, ItemMeta>> | null
  describe(root: string, patches: Readonly<Record<string, MetaPatch>>): Promise<string[] | null>
}
interface Described {
  items: Record<string, ItemMeta>
  unsent: Record<string, MetaPatch>
}
interface Held extends Described, Folded {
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
function described({ items, unsent }: Described, patches: Readonly<Record<string, MetaPatch>>): Described {
  return Object.entries(patches).reduce(
    (held, [at, patch]) => {
      const next = patched(held.items[at], patch)
      if (sameMeta(next, held.items[at])) return held
      return {
        items: withOrWithout(held.items, at, next ?? null),
        unsent: { ...held.unsent, [at]: { ...held.unsent[at], ...patch } },
      }
    },
    { items, unsent },
  )
}
const changedIn = (was: Record<string, ItemMeta>, now: Record<string, ItemMeta>): string[] =>
  Object.keys({ ...was, ...now }).filter((at) => !sameMeta(was[at], now[at]))
function buriedOf(saved: unknown): Record<string, ItemMeta> | null {
  if (!isRecord(saved)) return null
  const kept: Record<string, ItemMeta> = {}
  for (const [at, one] of Object.entries(saved)) {
    const meta = at === '' || insideItsSpace(at) ? metaOf(one) : null
    if (meta && Object.keys(meta).length) kept[at] = meta
  }
  return Object.keys(kept).length ? kept : null
}
const EMPTY: Held = { items: {}, unsent: {}, adopted: false, moved: false, account: null }
export class ItemMetaStore extends KeptByPath<Held, Described, Record<string, ItemMeta>> {
  private describing: Describing | null = null
  private hearing: ((path: string) => void)[] = []
  constructor(private readonly rootOf: (path: string | null) => string | null) {
    super(STORAGE_KEY, read, EMPTY, {
      read: buriedOf,
      cut: ({ items, unsent }, at, root) => {
        const [meta, waiting] = [parted(items, at, root), parted(unsent, at, root)]
        const none = !Object.keys({ ...meta.went, ...waiting.went }).length
        return none ? null : { left: { items: meta.left, unsent: waiting.left }, went: meta.went }
      },
      lay: (held, at, went, how) => {
        const here = Object.entries(went).map(([rest, meta]) => [landed(at, rest), meta] as const)
        return described(held, Object.fromEntries(here.filter(([path]) => how !== 'back' || !held.items[path])))
      },
    })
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
    this.mine(root, (held) => described(held, patches))
  }
  protected mine(root: string, make: (held: Described) => Partial<Described>): void {
    let changed: string[] = []
    const altered = this.alter(root, (held) => {
      const next = { ...held, ...make(held) }
      changed = changedIn(held.items, next.items)
      return next
    })
    if (!altered) return
    this.told(root, changed)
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
        unsent[at] = { ...meta, ...unsent[at] }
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
      changed = changedIn(held.items, items)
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
  protected override shift(root: string, was: string, now: string): void {
    const rekeyed = <T>(held: Record<string, T>) =>
      Object.fromEntries(Object.entries(held).map(([path, one]) => [movedTo(path, was, now, root) ?? path, one]))
    this.mine(root, ({ items, unsent }) => ({ items: rekeyed(items), unsent: rekeyed(unsent) }))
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
      if (landed !== null) patches[landed] = meta
    }
    this.setMany(there, patches)
  }
}
