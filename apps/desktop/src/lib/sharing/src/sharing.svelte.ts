import { untrack } from 'svelte'
import {
  api,
  ApiError,
  type GivenRole,
  type MemberRole,
  type RemoteSpace,
  type Seats,
  type SharedItem,
  type SharedTree,
  type SharedTreeNote,
  type Sharing,
  type SignIn,
  type SpaceRole,
  account,
  turnedDown,
} from '../../accounts/src/api'
import { message, prompt } from '../../ui-kit/src/api'
import { rooms } from '../../collab/src/api'
import {
  everyInFront,
  InOrder,
  isNumber,
  isRecord,
  joinPath,
  Kept,
  nameOf,
  picturesMoved,
  samePath,
  shownName,
  spaceHolding,
  stringList,
  within,
  without,
} from '../../platform/src/api'
import { type Origin, originOf, trustsHtml } from './trust'
import type { NoteDoc } from '../../documents/src/api'
import { keeping } from '../../file-ops/src/api'
import {
  providePort,
  sayNotice,
  type SharedNote,
  syncStore,
  whenPortProvided,
  workspaceView,
  type WorkspaceSpace,
  unawaited,
  pressLoaded,
} from '@orden/contracts'

const remoteIdFor = (root: string) => syncStore()?.remoteIdFor(root) ?? null
const idOf = (path: string) => syncStore()?.idOf(path) ?? null
function remoteOf(root: string): RemoteSpace | null {
  const id = remoteIdFor(root)
  if (!id) return null
  return account.spaces.find((one) => one.id === id) ?? null
}
function ownerIn(root: string): string | null {
  const remote = remoteOf(root)
  if (!remote || remote.role === 'owner') return account.user?.id ?? null
  return remote.people?.[0] ?? null
}
export function mayCarryBetween(from: string, to: string): boolean {
  if (roleOf(from) === 'owner') return true
  const owner = ownerIn(from)
  return owner !== null && owner === ownerIn(to)
}
export function roleOf(root: string): SpaceRole | null {
  const id = remoteIdFor(root)
  const listed = id ? account.spaces.find((one) => one.id === id) : undefined
  if (listed) return listed.role
  const kept = (id ? roleIn(syncStore()?.roleKept(root) ?? null) : null) ?? keptAt(root)?.role
  if (id && account.listed) return kept === 'owner' ? 'owner' : null
  if (kept) return kept
  return id ? null : 'owner'
}
export async function roleAsked(root: string): Promise<SpaceRole | null> {
  if (roleOf(root) === null) await account.loadSpaces().catch(() => undefined)
  return roleOf(root)
}
const roleIn = (value: unknown): SpaceRole | null =>
  value === 'owner' || value === 'write' || value === 'read' ? value : null
interface KeptRole {
  role: SpaceRole
  shared: boolean
  items: string[]
  once: boolean
  onceItems: string[]
}
function keptRole(saved: unknown): KeptRole | null {
  const one = isRecord(saved) ? saved : { role: saved, shared: true, once: false }
  const role = roleIn(one.role)
  if (!role) return null
  const shared = one.shared !== false
  const items = stringList(one.items) ?? []
  const once = typeof one.once === 'boolean' ? one.once : shared
  return { role, shared, items, once, onceItems: stringList(one.onceItems) ?? items }
}
const roles = new Kept<Record<string, KeptRole>>('orden:space-roles', (saved) =>
  Object.fromEntries(
    Object.entries(isRecord(saved) ? saved : {}).flatMap(([root, said]) => {
      const one = keptRole(said)
      return one ? [[root, one]] : []
    }),
  ),
)
const keptAt = (root: string): KeptRole | null => roles.value[root] ?? null
function rekeep(from: string, to: string | null): void {
  roles.change((held) => {
    const at = Object.keys(held).find((root) => samePath(root, from))
    const one = at === undefined ? undefined : held[at]
    if (at === undefined || !one) return held
    return to === null ? without(held, at) : { ...without(held, at), [to]: one }
  })
}
whenPortProvided('workspace.view', (view) =>
  view.follow(keeping({ spaceMoved: (from, to) => rekeep(from, to), forget: (root) => rekeep(root, null) })),
)
function roleListed(one: RemoteSpace): KeptRole {
  const items = one.sharedItems ?? []
  return {
    role: one.role,
    shared: one.shared,
    items,
    once: one.shared || !!one.onceShared,
    onceItems: [...items, ...(one.onceSharedItems ?? [])],
  }
}
export function rememberRoles(): void {
  const paired = workspaceView().spaces.filter(({ root }) => remoteIdFor(root))
  if (!paired.length) return
  const listed = paired.flatMap(({ root }) => {
    const one = remoteOf(root)
    return one ? [[root, one] as const] : []
  })
  roles.change(() => Object.fromEntries(listed.map(([root, one]) => [root, roleListed(one)])))
}
account.forgetWithSession(() => roles.change(() => ({})))
export function isShared(root: string): boolean {
  return remoteOf(root)?.shared ?? false
}
export function isSharedItem(path: string): boolean {
  const id = idOf(path)
  if (!id) return false
  return account.spaces.some((one) => one.sharedItems?.includes(id))
}
export const isWebNote = (path: string): boolean => /\.url$/i.test(path)
export function syncedIds(path: string): { space: string; note: string } | null {
  const holder = spaceHolding(workspaceView().spaces, path)
  const space = holder ? remoteIdFor(holder.root) : null
  const note = idOf(path)
  return space && note ? { space, note } : null
}
export function canShareItem(path: string | null | undefined): boolean {
  if (!path || isWebNote(path)) return false
  const space = spaceHolding(workspaceView().spaces, path)
  if (!space || !canShare(space)) return false
  return !!idOf(path)
}
export function hasOwnLink(path: string): boolean {
  const id = idOf(path)
  if (!id) return false
  return account.spaces.some((one) => one.linkedItems?.includes(id))
}
function canWrite(root: string): boolean {
  const role = roleOf(root)
  return role === 'owner' || role === 'write'
}
const spaceAt = (path: string) =>
  workspaceView().spaces.find((one) => samePath(one.root, path) || within(one.root, path) !== null)
function refuses(path: string): 'read' | 'unguarded' | null {
  const space = spaceAt(path)
  if (!space || canWrite(space.root)) return null
  return roleOf(space.root) === null ? 'unguarded' : 'read'
}
export function canWriteAt(path: string): boolean {
  return refuses(path) === null
}
providePort('writes.gate', {
  refuses,
  holdsSpaceAt: (path) => workspaceView().spaces.some((one) => samePath(one.root, path)),
})
export function canWriteIn(
  note: { path: string | null; shared: string | null; reads?: boolean } | null | undefined,
): boolean {
  if (!note) return true
  if (note.reads) return false
  if (note.shared !== null) return sharedWithYou.mayWrite(note.shared)
  return note.path === null || canWriteAt(note.path)
}
export function reachedByOthers(path: string | null): boolean {
  return reachedAs(path) !== null
}
export function reachedAs(path: string | null): Reach {
  if (path === null) return null
  const space = spaceHolding(workspaceView().spaces, path)
  return space ? reached(space.root, path) : null
}
export type Reach = 'space' | 'note' | null
export function reachedByOthersIn(root: string): boolean {
  const space = workspaceView().spaces.find((one) => samePath(one.root, root))
  return !!space && reached(space.root, null) !== null
}
function reached(root: string, path: string | null): Reach {
  const remote = remoteOf(root)
  const one = remote ? roleListed(remote) : keptAt(root)
  const unheard = !one && !account.listed && remoteIdFor(root) !== null
  if (unheard || one?.shared || one?.once || roleOf(root) !== 'owner') return 'space'
  if (!one?.onceItems.length) return null
  if (path === null) return 'note'
  const id = idOf(path)
  return (id ? one.onceItems.includes(id) : !remote && one.items.length > 0) ? 'note' : null
}
export function canTrustAgain(space: WorkspaceSpace): boolean {
  if (!ownsRemotely(space)) return false
  const listed = remoteOf(space.root)
  if (!listed || listed.shared || listed.sharedItems?.length) return false
  return reached(space.root, null) !== null
}
export async function trustAgain(space: WorkspaceSpace): Promise<void> {
  const { me } = account
  const id = remoteIdFor(space.root)
  if (!me || !id || !canTrustAgain(space)) return
  await api.trustSpace(me, id)
  await account.loadSpaces().catch(() => undefined)
}
export function originOfDocument(note: NoteDoc): Origin {
  return originOf({
    guest: account.guest !== null,
    pasted: note.pasted,
    shared: note.shared !== null || reachedByOthers(note.path),
    peers: (rooms.present[note.key] ?? 0) > 0,
  })
}
export function trustsHtmlIn(note: NoteDoc): boolean {
  return trustsHtml(originOfDocument(note))
}
export const sharedFromVault = ({ shared }: NoteDoc): boolean =>
  shared !== null && !!sharedWithYou.rootOf(shared)?.space.vault
export function trustsHtmlAt(path: string | null): boolean {
  return trustsHtml(
    originOf({
      guest: account.guest !== null,
      pasted: false,
      shared: reachedByOthers(path),
      peers: false,
    }),
  )
}
interface Someone {
  email?: string | null
  guest?: string | null
}
interface Asking {
  me: SignIn
  id: string
  item: string
  folder: string | undefined
}
export function addressesIn(typed: string): string[] {
  const said = typed.replace(/(?:"[^"]*"|[^,;<>"]*)\s*<([^<>\s]+)>/g, ' $1 ')
  const all = said.split(/[,;\s]+/).filter(Boolean)
  const keys = all.map((one) => one.toLowerCase())
  return all.filter((one, at) => keys.indexOf(one.toLowerCase()) === at)
}
const isCount = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) && value >= 0
export function readSeats(value: unknown): Seats | null {
  if (!isRecord(value)) return null
  const { used, most } = value
  return isCount(used) && isCount(most) && most > 0 ? { used, most } : null
}
export function isFull(seats: Seats | null): boolean {
  return seats !== null && seats.used >= seats.most
}
export function looksLikeAddress(one: string): boolean {
  return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(one)
}
class Share {
  spaceId = $state<string | null>(null)
  item = $state<string | null>(null)
  who = $state.raw<Sharing | null>(null)
  working = $state<string | null>(null)
  private sheet = 0
  private changes = 0
  error = $state<string | null>(null)
  email = $state('')
  role = $state<MemberRole>('write')
  wrongAddress = $state(false)
  get busy(): boolean {
    return this.working !== null
  }
  get seats(): Seats | null {
    return this.item ? null : readSeats(this.who?.seats)
  }
  get full(): boolean {
    return isFull(this.seats)
  }
  waiting(about: string): boolean {
    return this.working === about
  }
  look(space: WorkspaceSpace, path: string | null = null): Promise<unknown> {
    return untrack(() => {
      const spaceId = remoteIdFor(space.root)
      const item = path === null || isWebNote(path) ? null : idOf(path)
      if (!spaceId || (path !== null && !item)) return Promise.resolve()
      this.forget()
      this.spaceId = spaceId
      this.item = item
      return this.run((asking) => api.sharing(asking.me, asking.id, asking.item), 'sheet')
    })
  }
  async lookAgain(): Promise<void> {
    const { me } = account
    const { spaceId: id, item, sheet, changes } = this
    if (!me || !id || !this.who || this.busy) return
    const who = await api.sharing(me, id, item ?? '').catch(() => null)
    if (who && changes === this.changes) this.landed(sheet, who)
  }
  async linkUrl(): Promise<string | null> {
    const held = this.who?.link
    if (held) return held.url
    if (!(await this.setLink('read', 'approval'))) return null
    return this.who?.link?.url ?? null
  }
  forget() {
    this.sheet += 1
    this.spaceId = null
    this.item = null
    this.who = null
    this.working = null
    this.error = null
    this.email = ''
    this.wrongAddress = false
    this.role = 'write'
  }
  async invite() {
    if (isFull(this.seats)) return
    const addresses = addressesIn(this.email)
    if (!addresses.length) return
    this.wrongAddress = addresses.some((one) => !looksLikeAddress(one))
    if (this.wrongAddress) return
    const left = [...addresses]
    while (left.length && !isFull(this.seats)) {
      const address = left[0] ?? ''
      const role = this.item && this.role === 'admin' ? 'write' : this.role
      if (
        !(await this.change(
          (asking) => api.invite(asking.me, asking.id, address, role, asking.item, asking.folder),
          'invite',
          false,
        ))
      ) {
        break
      }
      left.shift()
      this.email = left.join(', ')
    }
  }
  resend(person: Someone & { role: GivenRole; admin?: boolean }) {
    const role = person.admin ? 'admin' : person.role
    return this.change(
      (asking) => api.invite(asking.me, asking.id, person.email ?? '', role, asking.item, asking.folder),
      whoIs(person),
    )
  }
  setRole(person: Someone, role: MemberRole) {
    if (role === 'admin' && (person.guest || this.item)) return Promise.resolve(false)
    return this.change(
      ({ me, id, item }) =>
        person.guest && role !== 'admin'
          ? api.setGuestRole(me, id, person.guest, role, item)
          : api.setMemberRole(me, id, person.email ?? '', role, item),
      whoIs(person),
    )
  }
  remove(person: Someone) {
    return this.change(
      ({ me, id, item }) =>
        person.guest ? api.removeGuest(me, id, person.guest, item) : api.removeMember(me, id, person.email ?? '', item),
      whoIs(person),
    )
  }
  setLink(role: GivenRole, mode: 'open' | 'approval') {
    return this.change(({ me, id, item, folder }) => api.setShareLink(me, id, role, mode, item, folder), 'link')
  }
  accept(person: Someone) {
    return this.change(
      ({ me, id, item }) =>
        person.guest
          ? api.acceptGuest(me, id, person.guest, item)
          : api.acceptRequest(me, id, person.email ?? '', item),
      whoIs(person),
    )
  }
  decline(person: Someone) {
    return this.change(
      ({ me, id, item }) =>
        person.guest
          ? api.removeGuest(me, id, person.guest, item)
          : api.declineRequest(me, id, person.email ?? '', item),
      whoIs(person),
    )
  }
  private async change(work: (asking: Asking) => Promise<Sharing>, about: string, goneIsDone = true): Promise<boolean> {
    const done = await this.run(work, about, goneIsDone)
    if (done) await account.loadSpaces().catch(() => undefined)
    return done
  }
  private run(work: (asking: Asking) => Promise<Sharing>, about: string, goneIsDone = true): Promise<boolean> {
    return untrack(() => this.running(work, about, goneIsDone))
  }
  private async running(work: (asking: Asking) => Promise<Sharing>, about: string, goneIsDone: boolean) {
    const { me } = account
    const id = this.spaceId
    if (!me || !id) return false
    if (this.working !== null) return false
    const asking: Asking = { me, id, item: this.item ?? '', folder: this.who?.folder }
    const sheet = this.sheet
    this.changes += 1
    this.working = about
    this.error = null
    try {
      return this.landed(sheet, await work(asking))
    } catch (error) {
      const was = JSON.stringify(this.who)
      if (outdated(error) && (await this.reread(asking, sheet))) {
        if (gone(error) ? goneIsDone : unanswered(error) && JSON.stringify(this.who) !== was) return true
      }
      if (sheet === this.sheet) this.error = message(error, 'could not reach the server')
      return false
    } finally {
      if (sheet === this.sheet) this.working = null
    }
  }
  private landed(sheet: number, who: Sharing): boolean {
    if (sheet !== this.sheet) return false
    this.who = who
    return true
  }
  private async reread(asking: Asking, sheet: number): Promise<boolean> {
    try {
      return this.landed(sheet, await api.sharing(asking.me, asking.id, asking.item))
    } catch {
      return false
    }
  }
}
export function whoIs(person: Someone): string {
  return `person:${person.guest ?? person.email ?? ''}`
}
function gone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}
const unanswered = (error: unknown): boolean => !(error instanceof ApiError) || error.status >= 500
function outdated(error: unknown): boolean {
  return unanswered(error) || gone(error) || (error instanceof ApiError && error.status === 409)
}
export const share = new Share()
export const members = new Share()
account.forgetWithSession(() => {
  share.forget()
  members.forget()
})
function ownsRemotely(space: WorkspaceSpace): boolean {
  return !!account.user && !!remoteIdFor(space.root) && roleOf(space.root) === 'owner'
}
export function managesSpace(root: string): boolean {
  return roleOf(root) === 'owner' || remoteOf(root)?.admin === true
}
export function canShare(space: WorkspaceSpace): boolean {
  return !!account.user && !!remoteIdFor(space.root) && managesSpace(space.root)
}
function sharedRootsAt(path: string): { root: string; id: string; space: string; folder: boolean | undefined }[] {
  const holder = spaceHolding(workspaceView().spaces, path)
  const space = holder ? remoteIdFor(holder.root) : null
  const remote = holder ? remoteOf(holder.root) : null
  if (!space) return []
  return (remote?.sharedItems ?? []).flatMap((id) => {
    const at = syncStore()?.pathOf(id)
    return at ? [{ root: at, id, space, folder: remote?.sharedWithFolder?.includes(id) }] : []
  })
}
export async function mayLeaveShared(paths: readonly string[], intoFolder: string): Promise<boolean | null> {
  const { covers } = await import('./subtree')
  for (const path of paths) {
    const to = joinPath(intoFolder, nameOf(path))
    const lost = sharedRootsAt(path).find(
      ({ root, folder }) => root !== path && covers(root, path, folder) && !covers(root, to, folder),
    )
    if (!lost) continue
    const people = account.me
      ? await api
          .sharing(account.me, lost.space, lost.id)
          .then((who) => who.members.length + (who.link?.mode === 'open' ? 1 : 0))
          .catch(() => 0)
      : 0
    const name = shownName(nameOf(lost.root))
    return prompt.confirm({
      title: `Move out of the shared ${name}?`,
      ...(people ? { detail: `${people} ${people === 1 ? 'person loses' : 'people lose'} access.` } : {}),
      confirmLabel: 'Move out',
    })
  }
  return null
}
class ShareAsk {
  path = $state<string | null>(null)
}
export const shareAsk = new ShareAsk()
export async function shareThisFile(path: string) {
  await workspaceView().openEntry(path)
  shareAsk.path = path
}
const ASK_EVERY = 15_000
const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
}
const endOf = (name: string) => /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
const typeOf = (name: string) => TYPES[endOf(name)] ?? 'application/octet-stream'
const headsAt = (path: string, folder: string) => {
  if (!path.startsWith(`${folder}/`)) return false
  const name = path.slice(folder.length + 1)
  const last = folder.slice(folder.lastIndexOf('/') + 1)
  return /^_?index\.md$/i.test(name) || (/\.md$/i.test(name) && name.slice(0, -3) === last)
}
export type Keep = (name: string, bytes: Uint8Array<ArrayBuffer>, mime: string) => Promise<unknown>
const openShared = () =>
  new Set(workspaceView().tabs.flatMap(({ path, note }) => (path === null && note.shared ? [note.shared] : [])))
interface SharedCrumb {
  name: string
  id: string | null
}
class SharedWithYou {
  items = $state.raw<SharedItem[]>([])
  trees = $state.raw<Record<string, SharedTree>>({})
  opening = $state<string | null>(null)
  rootOf(id: string): SharedItem | null {
    const own = this.items.find((one) => one.id === id)
    if (own) return own
    const root = Object.entries(this.trees).find(([, tree]) => tree.notes.some((one) => one.id === id))?.[0]
    return root ? (this.items.find((one) => one.id === root) ?? null) : null
  }
  private nameOf(id: string): string | null {
    const item = this.rootOf(id)
    if (!item || item.id === id) return item?.name ?? null
    return this.trees[item.id]?.notes.find((one) => one.id === id)?.title ?? null
  }
  below(item: SharedItem): SharedTreeNote[] {
    return (this.trees[item.id]?.notes ?? []).filter((one) => one.id !== item.id)
  }
  crumbs(id: string): SharedCrumb[] {
    const item = this.rootOf(id)
    const tree = item ? this.trees[item.id] : undefined
    const note = tree?.notes.find((one) => one.id === id)
    if (!item || !tree || !note || note.id === item.id) return []
    const out: SharedCrumb[] = [{ name: item.name, id: item.id }]
    const parts = note.path.split('/')
    for (let at = 1; at < parts.length; at++) {
      const folder = parts.slice(0, at).join('/')
      const head = tree.notes.find((one) => one.kind !== 'file' && headsAt(one.path, folder))
      if (head?.id === note.id) break
      out.push({ name: head?.title ?? parts[at - 1] ?? folder, id: head?.id ?? null })
    }
    return [...out, { name: note.title, id: null }]
  }
  async openIn(id: string) {
    const item = this.rootOf(id)
    const note = item ? this.trees[item.id]?.notes.find((one) => one.id === id) : undefined
    if (item?.id === id) await this.open(item)
    else if (item && note) await this.openBelow(item, note)
  }
  mayMake(item: SharedItem): boolean {
    const folder = item.path.slice(0, item.path.lastIndexOf('/'))
    return item.role === 'write' && !!folder && (item.folder ?? headsAt(item.path, folder))
  }
  makeNote(item: SharedItem): Promise<void> {
    return pressLoaded(() => import('./shared-tree')).then((one) => one.makeNote(this, item))
  }
  private pictures = new Map<string, string | null>()
  picture(fromId: string, src: string, plain = false): string | null {
    const key = `${fromId}\n${plain}\n${src}`
    const held = this.pictures.get(key)
    if (held !== undefined) return held
    this.pictures.set(key, null)
    if (account.signIn) {
      void api
        .sharedFile(account.signIn, fromId, src, plain)
        .then((bytes) => {
          this.pictures.set(key, URL.createObjectURL(new Blob([bytes], { type: typeOf(src) })))
          picturesMoved()
        })
        .catch((error: unknown) => turnedDown(error) || this.pictures.delete(key))
    }
    return null
  }
  async handOut(fromId: string, src: string, keep: Keep): Promise<boolean> {
    if (!account.signIn) return false
    const bytes = await api.sharedFile(account.signIn, fromId, src, true).catch(() => null)
    if (!bytes) return false
    const name = nameOf(src) || 'file'
    await keep(name, bytes, typeOf(name))
    return true
  }
  private looking = new Map<string, Promise<SharedTree | null>>()
  ask(id: string, signIn: SignIn): Promise<SharedTree | null> {
    const asked = api.sharedTree(signIn, id).catch(() => null)
    this.looking.set(id, asked)
    void asked.then((tree) => {
      if (this.looking.get(id) !== asked) return
      this.looking.delete(id)
      if (tree) this.trees = { ...this.trees, [id]: tree }
    })
    return asked
  }
  private async lookTrees(
    items: readonly SharedItem[],
    signIn: SignIn,
    open: ReadonlySet<string>,
    newest: () => boolean,
  ) {
    const found = await Promise.all(items.map((item) => this.ask(item.id, signIn)))
    if (!newest()) return
    const kept = new Set(items.map((item) => item.id))
    this.trees = Object.fromEntries(Object.entries(this.trees).filter(([id]) => kept.has(id)))
    if (found.some((tree) => !tree)) return
    for (const id of open) workspaceView().sharedAs(id, this.nameOf(id))
  }
  async treeOf(item: SharedItem): Promise<SharedTree | null> {
    const held = this.trees[item.id]
    const { signIn } = account
    if (held || !signIn) return held ?? null
    if (!this.looking.has(item.id)) unawaited(this.ask(item.id, signIn))
    while (this.looking.has(item.id) && !this.trees[item.id]) await this.looking.get(item.id)
    return this.trees[item.id] ?? null
  }
  async openBelow(item: SharedItem, note: SharedTreeNote, keep?: Keep) {
    if (note.kind !== 'file') await this.open({ id: note.id, path: note.path, name: note.title })
    else if (keep && !this.opening) {
      const { signIn } = account
      if (!(await this.handOut(item.id, note.path, keep)) && signIn?.stands()) sayNotice('No access')
    }
  }
  follow(fromId: string, target: string, keep?: Keep): Promise<void> {
    return pressLoaded(() => import('./shared-tree')).then((one) => one.follow(this, fromId, target, keep))
  }
  private asking: (() => void) | undefined
  private readonly listings = new InOrder()
  mayWrite(id: string): boolean {
    return this.rootOf(id)?.role === 'write'
  }
  get byOwner(): { owner: string; items: SharedItem[] }[] {
    const out: { owner: string; items: SharedItem[] }[] = []
    for (const item of this.items) {
      const held = out.find((one) => one.owner === item.owner.name)
      if (held) held.items.push(item)
      else out.push({ owner: item.owner.name, items: [item] })
    }
    return out
  }
  async load() {
    const { signIn } = account
    if (!signIn) {
      this.forget()
      return
    }
    const newest = this.listings.ask()
    const open = openShared()
    try {
      const { shared } = await api.shared(signIn)
      if (!newest()) return
      this.items = shared
      unawaited(this.lookTrees(shared, signIn, open, newest))
      if (shared.length) this.keepAsking()
      else this.stop()
    } catch {
      // Nothing to say. The next pass asks again.
    }
  }
  stop() {
    this.asking?.()
    this.asking = undefined
  }
  forget() {
    this.stop()
    this.listings.past()
    this.items = []
    this.looking.clear()
    this.trees = {}
    for (const url of this.pictures.values()) if (url) URL.revokeObjectURL(url)
    this.pictures.clear()
  }
  private keepAsking() {
    this.asking ??= everyInFront(() => void this.load(), ASK_EVERY)
  }
  async open(item: SharedNote) {
    const { signIn } = account
    if (!signIn || this.opening) return
    if (workspaceView().showingShared(item.id)) {
      workspaceView().openShared(item, '')
      return
    }
    this.opening = item.id
    try {
      const { content } = await api.readNote(signIn, item.id)
      workspaceView().openShared(item, content)
    } catch {
      await this.load()
    } finally {
      this.opening = null
    }
  }
  async leave(item: SharedItem) {
    const { signIn } = account
    if (!signIn) return
    this.listings.past()
    this.items = this.items.filter((one) => one.id !== item.id)
    for (const { id } of [item, ...this.below(item)]) workspaceView().sharedAs(id, null)
    try {
      await api.leaveShared(signIn, item.id)
      this.listings.past()
    } catch {
      await this.load()
    }
  }
}
export const sharedWithYou = new SharedWithYou()
account.forgetWithSession(() => sharedWithYou.forget())
