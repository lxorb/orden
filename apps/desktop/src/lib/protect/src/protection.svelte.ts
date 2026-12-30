import { fitted } from '@orden/markdown/paths'
import { providePort } from '@orden/contracts'
import { foreignCopy } from '@orden/sync-core'
import {
  foldsIn,
  insideSpace,
  movedTo,
  pathKeyAs,
  relativeTo,
  samePath,
  within,
  forget,
  isRecord,
  Kept,
  readEach,
  stored,
  storedText,
  without,
  withOrWithout,
} from '../../platform/src/api'
import { account } from '../../accounts/src/api'
import { type KeptByPath, landed, moving, type Moving, parted } from '../../file-ops/src/api'
import type { Cost } from './scrypt'
import type { Locks } from './buried'
import { unlocks } from './unlocked.svelte'
import {
  type Held,
  isFull,
  knownThere,
  lockable,
  met,
  same,
  sending,
  SPACE,
  spacesIn,
  TOO_MANY,
  type Way,
  type Ways,
} from './ways'

export const STORAGE_KEY = 'orden:protected'
const PASSWORDS_KEY = 'orden:protect-passwords'
const PASSWORD_KEY = 'orden:protect-password'
const OWNER_KEY = 'orden:protect-password-account'
const DEVICE = ''
export interface Lock {
  root: string
  key: string
  way: Way
}
export interface Hashed extends Cost {
  salt: string
  hash: string
  at?: number
}
const MOST_N = 1 << 20
const MOST_WORK = 1 << 19
export function hashedOf(value: unknown): Hashed | null {
  if (!isRecord(value)) return null
  const { n, r, p, salt, hash, at } = value
  const whole = (one: unknown, most: number): one is number =>
    Number.isInteger(one) && (one as number) > 0 && (one as number) <= most
  if (!whole(n, MOST_N) || (n & (n - 1)) !== 0 || !whole(r, 32) || !whole(p, 16)) return null
  if (n * r * p > MOST_WORK) return null
  if (typeof salt !== 'string' || typeof hash !== 'string') return null
  if (!/^[A-Za-z0-9+/=]{4,64}$/.test(salt) || !/^[A-Za-z0-9+/=]{4,128}$/.test(hash)) return null
  return { n, r, p, salt, hash, ...(whole(at, Number.MAX_SAFE_INTEGER) && { at }) }
}
type Spaces = Record<string, Held>
export const buried = () => import('./buried')
const synced = () => import('./synced')
function originalName(part: string): string {
  let name = part
  for (let copy = foreignCopy(name); copy !== null && copy.original !== name; copy = foreignCopy(name)) {
    name = copy.original
  }
  return name
}
function copiedFrom(path: string): string | null {
  const original = path
    .split(/([\\/])/)
    .map(originalName)
    .join('')
  return original === path ? null : original
}
function holderOf(path: string): string | null {
  return /\.pages\.pdf$/i.test(path) ? path.slice(0, -'.pdf'.length) : null
}
function originalsOf(path: string): string[] {
  const copy = copiedFrom(path)
  const found = [copy, holderOf(path), copy === null ? null : holderOf(copy)]
  return [...new Set(found.filter((one) => one !== null))]
}
function paperMoving(from: string, to: string): [string, string] | null {
  return /\.pages$/i.test(from) && /\.pages$/i.test(to) ? [`${from}.pdf`, `${to}.pdf`] : null
}
function passwordsIn(saved: unknown): Record<string, Hashed> {
  if (isRecord(saved)) return readEach(saved, hashedOf)
  const old = hashedOf(stored(PASSWORD_KEY))
  return old ? { [storedText(OWNER_KEY) ?? DEVICE]: old } : {}
}
const signedInAs = () => account.user?.id ?? null
const keyAt = (root: string, path: string) => (path === root ? SPACE : relativeTo(root, path))
export class Protection {
  private revision = $state(0)
  private readonly keptSpaces = new Kept(STORAGE_KEY, spacesIn, { heard: () => this.revision++ })
  private readonly keptPasswords = new Kept(PASSWORDS_KEY, passwordsIn)
  constructor(private readonly who: () => string | null = signedInAs) {
    if (storedText(PASSWORD_KEY) === null) return
    this.keptPasswords.change((all) => all)
    if (storedText(PASSWORDS_KEY) === null) return
    forget(PASSWORD_KEY)
    forget(OWNER_KEY)
  }
  private get spaces(): Spaces {
    return this.keptSpaces.value
  }
  private get passwords(): Record<string, Hashed> {
    return this.keptPasswords.value
  }
  private get me(): string {
    return this.who() ?? DEVICE
  }
  private ownerOf(root: string): string {
    return this.spaces[root]?.account ?? this.me
  }
  get any(): boolean {
    return Object.values(this.spaces).some((one) => Object.keys(one.ways).length > 0)
  }
  get seen(): string {
    return this.any ? `${String(this.revision)}:${String(unlocks.revision)}` : ''
  }
  private readonly shut = $derived(
    Object.keys(this.spaces)
      .map((root) => {
        const folds = foldsIn(root)
        const keys = this.shutOf(root).map((key) => pathKeyAs(key === SPACE ? root : insideSpace(root, key), folds))
        return { folds, keys: keys.map((key) => ({ key, under: `${key}/` })) }
      })
      .filter((one) => one.keys.length),
  )
  locked(path: string | null | undefined): boolean {
    if (!path || !this.shut.length) return false
    return [path, ...originalsOf(path)].some((one) => this.shutAt(one))
  }
  private shutAt(path: string): boolean {
    const exact = pathKeyAs(path, false)
    let folded: string | null = null
    return this.shut.some(({ folds, keys }) => {
      const at = folds ? (folded ??= pathKeyAs(path, true)) : exact
      return keys.some(({ key, under }) => at === key || at.startsWith(under))
    })
  }
  private locksOf(root: string): Lock[] {
    return Object.entries(this.ways(root)).map(([key, way]) => ({ root, key, way }))
  }
  private shutOf(root: string): string[] {
    return this.locksOf(root)
      .filter((one) => unlocks.shut([one]))
      .map((one) => one.key)
  }
  shutIn(root: string): string[] | null {
    const shut = this.shutOf(root)
    return shut.includes(SPACE) ? null : shut
  }
  protectedIn(root: string): string[] {
    return Object.keys(this.ways(root)).map((key) => (key === SPACE ? root : insideSpace(root, key)))
  }
  get protectedRoots(): string[] {
    return Object.keys(this.spaces).filter((one) => this.protectedIn(one).length)
  }
  agentsMayAllOf(root?: string | null): boolean {
    return (root ? [root] : Object.keys(this.spaces)).every((one) => unlocks.agentsMay(this.locksOf(one)))
  }
  agentsMay(path: string | null | undefined): boolean {
    return !path || !this.any || unlocks.agentsMay(this.covering(path))
  }
  get password(): Hashed | null {
    return this.passwords[this.me] ?? null
  }
  passwordFor(path: string): Hashed | null {
    const owners = this.covering(path)
      .filter((one) => one.way === 'password')
      .map((one) => this.ownerOf(one.root))
    const owner = owners[0] ?? this.me
    return owners.every((one) => one === owner) ? (this.passwords[owner] ?? null) : null
  }
  passwordMayLock(root: string): boolean {
    return this.ownerOf(root) === this.me
  }
  setPassword(hashed: Hashed | null): void {
    const me = this.me
    const at = Date.now()
    this.keptPasswords.change((all) => withOrWithout(all, me, hashed && { ...hashed, at }))
    if (hashed && me !== DEVICE)
      void synced()
        .then((one) => one.pushPassword())
        .catch(() => undefined)
  }
  adoptPassword(theirs: Hashed | null, accountId: string): boolean {
    this.ownedBy(accountId)
    const newer = (one: Hashed, other: Hashed | null | undefined) => !other || (one.at ?? 0) > (other.at ?? 0)
    if (theirs) {
      this.keptPasswords.change((all) => {
        const mine = all[accountId]
        return mine && newer(mine, theirs) ? all : { ...all, [accountId]: theirs }
      })
    }
    const mine = this.passwords[accountId]
    return mine !== undefined && newer(mine, theirs)
  }
  ownedBy(accountId: string): void {
    this.keptPasswords.change((all) => {
      const unowned = all[DEVICE]
      return unowned && accountId !== DEVICE ? { [accountId]: unowned, ...without(all, DEVICE) } : all
    })
  }
  adopt(root: string, space: string, accountId: string, theirs: Ways, sent?: Ways): boolean {
    let owed = false
    this.remake((spaces) => {
      if (sent && !spaces[root]) return spaces
      const next = met(spaces[root], space, accountId, theirs, sent)
      owed = !same(next.ways, theirs)
      return JSON.stringify(next) === JSON.stringify(spaces[root]) ? spaces : { ...spaces, [root]: next }
    })
    return owed
  }
  sending(root: string, space: string, accountId: string): { protected: Ways; base: Ways } | null {
    let body: { protected: Ways; base: Ways } | null = null
    this.keptSpaces.change((spaces) => {
      const going = spaces[root] ? sending(spaces[root], space, accountId) : null
      body = going?.body ?? null
      return going ? { ...spaces, [root]: going.held } : spaces
    })
    return body
  }
  heldThere(root: string, space: string): readonly string[] {
    const known = knownThere(this.keptSpaces.now[root], space, this.me)
    return Object.keys(known).filter((key) => known[key] !== null)
  }
  covering(path: string): Lock[] {
    const out = this.coveringAt(path)
    for (const original of originalsOf(path)) {
      for (const one of this.coveringAt(original)) {
        if (!out.some((mine) => mine.key === one.key && samePath(mine.root, one.root))) out.push(one)
      }
    }
    return out
  }
  private coveringAt(path: string): Lock[] {
    return Object.keys(this.spaces).flatMap((root) => {
      const at = within(root, path, root)
      return at === null ? [] : this.locksOf(root).filter(({ key }) => within(key, at, root) !== null)
    })
  }
  own(root: string, path: string): Lock | null {
    const key = keyAt(root, path)
    const way = this.ways(root)[key]
    return way ? { root, key, way } : null
  }
  marked(root: string, path: string): boolean {
    if (this.own(root, path)) return true
    const original = copiedFrom(path)
    return original !== null && this.own(root, original) !== null
  }
  ways(root: string): Ways {
    return this.spaces[root]?.ways ?? {}
  }
  set(root: string, path: string, way: Way | null): void {
    const key = keyAt(root, path)
    if (key !== SPACE && !lockable(fitted(key))) return
    const held = this.ways(root)
    if (way && !(key in held) && isFull(held)) throw new Error(TOO_MANY)
    this.put(root, (now) => withOrWithout(now, key, way))
  }
  keyed(root: string, came: Ways): void {
    const fresh = Object.entries(came).filter(([key]) => lockable(key) && fitted(key) === key)
    this.locks.lay(root, Object.fromEntries(fresh))
  }
  unkeyed(root: string, keys: readonly string[]): void {
    this.locks.lift(root, (key) => keys.includes(key))
  }
  bytesWith(root: string, ways: Ways): number {
    const all = Object.fromEntries(Object.entries(this.spaces).map(([one, kept]) => [one, kept.ways]))
    return new TextEncoder().encode(JSON.stringify({ ...all, [root]: ways })).length
  }
  private filesNear: (path: string) => readonly string[] = () => []
  seesFiles(near: (path: string) => readonly string[]): void {
    this.filesNear = near
  }
  heldWithin(root: string, path: string): string[] {
    const at = relativeTo(root, path)
    const original = copiedFrom(path)
    const was = original === null ? null : relativeTo(root, original)
    const held: string[] = []
    for (const key of Object.keys(this.ways(root))) {
      if (key === SPACE) continue
      if (within(at, key, root) !== null) held.push(key)
      const mapped = was === null ? null : movedTo(key, was, at, root)
      if (mapped !== null && mapped !== key) held.push(mapped)
    }
    return held
  }
  agentsMayAll(path: string | null | undefined): boolean {
    if (!path || !this.any) return true
    if (!this.agentsMay(path)) return false
    return Object.keys(this.spaces).every(
      (root) =>
        within(root, path, root) === null ||
        this.heldWithin(root, path).every((key) => this.agentsMay(insideSpace(root, key))),
    )
  }
  private insideCopiesKept(path: string, root: string): void {
    if (!this.any || copiedFrom(path) === null) return
    const came: Ways = {}
    for (const key of this.heldWithin(root, path)) {
      const way = lockable(fitted(key)) && this.covering(insideSpace(root, key))[0]?.way
      if (way) came[key] = way
    }
    this.locks.lay(root, came)
  }
  private copiesKept(path: string, root: string): void {
    this.insideCopiesKept(path, root)
    if (!this.any) return
    const came: Ways = {}
    for (const one of this.filesNear(path)) {
      const original = copiedFrom(one)
      if (original === null || within(path, original, root) === null) continue
      const way = this.covering(one)[0]?.way
      const key = relativeTo(root, one)
      if (way && !this.coveringAt(one).length && lockable(fitted(key))) came[key] = way
    }
    this.locks.lay(root, came)
  }
  moved(from: string, to: string, root: string | null, into: string | null = root): void {
    this.beside?.moved?.(from, to, root, into)
    this.keptSpaces.reread()
    if (root === null || from === to) return
    void buried().then((one) => one.follow(from, to))
    this.copiesKept(from, root)
    const move = moving(from, to, root, into)
    if (!move.was) return
    const above = this.covering(from).find((one) => one.key !== move.was)
    this.carry(move, root)
    if (move.now) this.carryAround(from, to, root, move.there, above)
  }
  private carryAround(from: string, to: string, root: string, into: string, above: Lock | undefined): void {
    if (above && !this.covering(to).length) this.locks.lay(into, { [relativeTo(into, to)]: above.way })
    const paper = paperMoving(from, to)
    if (paper) this.copied(...paper, root, into)
  }
  private carry(move: Moving, root: string): void {
    if (!move.across) {
      const named = (key: string) => (key === SPACE ? key : (movedTo(key, move.was, move.now ?? '', root) ?? key))
      this.put(root, (held) => Object.fromEntries(Object.entries(held).map(([key, way]) => [named(key), way])))
      return
    }
    const { was, there, now } = move
    const { went } = parted(this.ways(root), was, root)
    this.locks.lift(root, (key) => within(was, key, root) !== null)
    if (now === null) return
    const came = Object.entries(went).map(([rest, way]) => [landed(now, rest), way] as const)
    this.put(there, (held) => ({ ...held, ...Object.fromEntries(came) }))
  }
  beside: (KeptByPath & { copied(from: string, to: string): void }) | null = null
  copied(from: string, to: string, root: string | null, into: string | null): void {
    this.beside?.copied(from, to)
    this.keptSpaces.reread()
    if (root === null || into === null) return
    this.insideCopiesKept(from, root)
    const was = relativeTo(root, from)
    const now = relativeTo(into, to)
    if (!lockable(fitted(now))) return
    const came: Ways = {}
    for (const [key, way] of Object.entries(this.ways(root))) {
      const at = key === SPACE ? null : movedTo(key, was, now, root)
      if (at !== null) came[at] = way
    }
    const above = this.covering(from).find((one) => one.key !== was)
    this.put(into, (held) => ({ ...held, ...came }))
    this.carryAround(from, to, root, into, above)
  }
  async gone(path: string, root: string | null, back?: string): Promise<void> {
    this.beside?.gone?.(path, root, back)
    if (root === null) return
    const burying = await buried()
    this.keptSpaces.reread()
    this.copiesKept(path, root)
    const at = relativeTo(root, path)
    const went = (key: string) => key !== SPACE && within(at, key, root) !== null
    const above = this.covering(path).find((one) => one.key !== at)
    if (!Object.keys(this.ways(root)).some(went) && !above) return
    const held = { ...(above && { [at]: above.way }), ...this.ways(root) }
    await burying.bury(root, at, back, held, this.locks)
  }
  cameBack(path: string, root: string | null, back: string): Promise<void> | undefined {
    this.beside?.cameBack?.(path, root, back)
    return root === null ? undefined : this.unbury(back, root, relativeTo(root, path))
  }
  async unbury(back: string | null, root: string, at: string, was = at, only = false) {
    await (await buried()).unburied(back, root, at, was, only, this.locks)
  }
  async returning(
    back: string | null,
    root: string | null,
    path: string,
    kind: 'file' | 'folder',
    land: (to: string) => Promise<string | null>,
  ) {
    if (back === null || root === null) return land(path)
    return (await buried()).returning(back, root, path, kind, land, this.locks)
  }
  async finishLeft(): Promise<void> {
    await (await buried()).finishLeft(this.locks)
  }
  private readonly locks: Locks = {
    held: (root) => this.ways(root),
    lay: (root, came) => this.put(root, (held) => ({ ...came, ...held })),
    lift: (root, goes) => {
      if (goes) this.put(root, (held) => Object.fromEntries(Object.entries(held).filter(([key]) => !goes(key))))
      else this.remake((spaces) => without(spaces, root))
    },
  }
  spaceMoved(from: string, to: string): void {
    this.beside?.spaceMoved?.(from, to)
    if (from === to) return
    const moved = this.remake((spaces) => {
      const kept = spaces[from]
      return kept ? { ...without(spaces, from), [to]: kept } : spaces
    })
    if (moved) void buried().then((one) => one.moveSpace(from, to))
  }
  async forget(root: string, back?: string): Promise<void> {
    this.beside?.forget?.(root, back)
    const burying = await buried()
    this.keptSpaces.reread()
    if (!(root in this.spaces)) return
    await burying.bury(root, SPACE, back, this.ways(root), this.locks)
  }
  private put(root: string, make: (held: Ways) => Ways): void {
    const altered = this.remake((spaces) => {
      const held = spaces[root]
      const ways = make(held?.ways ?? {})
      if (same(ways, held?.ways ?? {})) return spaces
      return { ...spaces, [root]: { ...held, ways, account: held?.account ?? this.who() } }
    })
    if (altered)
      void synced()
        .then((one) => one.pushWays(root))
        .catch(() => undefined)
  }
  private remake(make: (spaces: Spaces) => Spaces): boolean {
    const before = this.spaces
    this.keptSpaces.change(make)
    if (this.spaces === before) return false
    this.revision++
    return true
  }
}
export function noteBehind(tab: { kind: string; path: string | null; behind?: string | null }): string | null {
  return tab.kind === 'view' ? null : (tab.path ?? tab.behind ?? null)
}
export const protection = new Protection()
providePort('lock.note', (path) => {
  if (protection.locked(path)) return 'shut'
  return protection.covering(path).length ? 'open' : 'none'
})
