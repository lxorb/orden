import {
  api,
  type RemoteSpace,
  type SharedItem,
  type SharedTree,
  type SharedTreeNote,
  type SignIn,
  type SpaceRole,
  account,
  turnedDown,
} from '../../accounts/src/api'
import { Left, message, prompt } from '../../ui-kit/src/api'
import {
  everyInFront,
  folderOf,
  InOrder,
  isRecord,
  joinPath,
  Kept,
  mimeOfPath,
  nameOf,
  picturesMoved,
  quietly,
  samePath,
  rowName,
  shownName,
  spaceHolding,
  stringList,
  UNKNOWN_TYPE,
  within,
  without,
} from '../../platform/src/api'
import { covers, headsFolder } from './subtree'
import { carriedIn, carriedNow, carryTo, dropCarried, isCarried } from './carried'
import { roleFor } from '@orden/sync-core'
import type { NoteDoc } from '../../documents/src/api'
import { keeping } from '../../file-ops/src/api'
import {
  HERE,
  type Into,
  providePort,
  sayNotice,
  type SharedNote,
  syncStore,
  whenPortProvided,
  workspaceView,
  type WorkspaceSpace,
  unawaited,
  onceLoaded,
  pressLoaded,
} from '@orden/contracts'

const sharedTree = onceLoaded(() => import('./shared-tree'))
export const remoteIdFor = (root: string) => syncStore()?.remoteIdFor(root) ?? null
export const idOf = (path: string) => syncStore()?.idOf(path) ?? null
const spaceAt = (path: string) => spaceHolding(workspaceView().spaces, path)
const remoteOf = (root: string) => account.space(remoteIdFor(root))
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
  const listed = remoteOf(root)
  if (listed) return listed.role
  const id = remoteIdFor(root)
  const kept = (id ? roleIn(syncStore()?.roleKept(root) ?? null) : null) ?? keptAt(root)?.role
  if (id && account.listed) return kept === 'owner' ? 'owner' : null
  if (kept) return kept
  return id ? null : 'owner'
}
export async function roleAsked(root: string): Promise<SpaceRole | null> {
  if (roleOf(root) === null) await account.loadSpaces().catch(quietly)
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
  left: string[]
}
function keptRole(saved: unknown): KeptRole | null {
  const one = isRecord(saved) ? saved : { role: saved, shared: true, once: false }
  const role = roleIn(one.role)
  if (!role) return null
  const shared = one.shared !== false
  const items = stringList(one.items) ?? []
  const once = typeof one.once === 'boolean' ? one.once : shared
  return { role, shared, items, once, onceItems: stringList(one.onceItems) ?? items, left: stringList(one.left) ?? [] }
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
  view.follow(
    keeping({ spaceMoved: (from, to) => rekeep(from, to), forget: (root) => rekeep(root, null), moved: tookOut }),
  ),
)
function roleListed(one: RemoteSpace, left: string[] = []): KeptRole {
  const items = one.sharedItems ?? []
  const once = one.shared || !!one.onceShared
  const onceItems = [...items, ...(one.onceSharedItems ?? []), ...(one.onceSharedFolders ?? [])]
  return { role: one.role, shared: one.shared, items, once, onceItems, left }
}
function settled(one: RemoteSpace, left: string[] = []): KeptRole {
  const role = roleListed(one)
  const named = new Set(role.onceItems)
  return { ...role, left: role.once || named.size ? left.filter((id) => !named.has(id)) : [] }
}
function heldOf(root: string): KeptRole | null {
  const [remote, kept] = [remoteOf(root), keptAt(root)]
  return remote ? roleListed(remote, kept?.left) : kept
}
function idsUp(root: string, path: string): (string | null)[] {
  const ids = []
  for (let at = within(root, path); at; at = folderOf(at)) ids.push(idOf(joinPath(root, at)))
  return ids
}
function isMarked({ onceItems, left }: KeptRole, root: string, path: string): boolean {
  const ids = idsUp(root, path)
  return ids.some((id) => id === null || onceItems.includes(id)) || left.includes(ids[0] ?? '')
}
function tookOut(from: string, to: string, root: string | null): void {
  const one = root === null ? null : heldOf(root)
  if (root === null || !one || !idsUp(root, folderOf(from)).some((id) => one.onceItems.includes(id ?? ''))) return
  const went = [from, to].flatMap((path) => syncStore()?.idsIn(path) ?? [])
  roles.change((held) => {
    const was = held[root] ?? one
    return { ...held, [root]: { ...was, left: [...new Set([...was.left, ...went])] } }
  })
}
function theirsIn(root: string, from: string, to: string): string[] {
  if (reached(root, null) === 'space') return [from]
  const one = heldOf(root)
  const marks = [...(one?.onceItems ?? []), ...(one?.left ?? [])]
  if (!marks.length) return []
  const above = [idOf(from) ?? idOf(to), ...idsUp(root, folderOf(from))]
  const unknown = !syncStore()?.idsIn(root).length
  if (above.some((id) => (id === null ? unknown : marks.includes(id)))) return [from]
  return marks.flatMap((id) => syncStore()?.pathOf(id) ?? [])
}
const went = (from: string, to: string) => carryTo(from, to, [], true)
function copied(from: string, to: string, leaves = false): () => void {
  const root = spaceAt(from)?.root
  const stays = root !== undefined && samePath(root, spaceAt(to)?.root) && reached(root, null) === 'space'
  return stays ? () => undefined : carryTo(from, to, root === undefined ? [] : theirsIn(root, from, to), leaves)
}
export const othersWords = {
  brought: (path: string) => carryTo(path, path, [path]),
  copied: (from: string, to: string) => copied(from, to),
  moved: (from: string, to: string, root: string | null, into: string | null = root) =>
    samePath(root, into) ? went(from, to) : copied(from, to, true),
  gone: (path: string, _root: string | null, back?: string) => (back ? went(path, back) : dropCarried(path)),
  cameBack: (path: string, _root: string | null, back: string) => went(back, path),
  spaceMoved: went,
  forget: (root: string, back?: string) => back && carryTo(root, back, theirsIn(root, root, back), true),
}
export function rememberRoles(): void {
  const paired = workspaceView().spaces.filter(({ root }) => remoteIdFor(root))
  if (!paired.length) return
  const listed = paired.flatMap(({ root }) => {
    const one = remoteOf(root)
    return one ? [[root, one] as const] : []
  })
  roles.change((held) => Object.fromEntries(listed.map(([root, one]) => [root, settled(one, held[root]?.left)])))
}
account.forgetWithSession(() => roles.change(() => ({})))
export function isShared(root: string): boolean {
  return remoteOf(root)?.shared ?? false
}
function anyLists(path: string, items: (one: RemoteSpace) => string[] | undefined): boolean {
  const id = idOf(path)
  return id !== null && account.spaces.some((one) => items(one)?.includes(id))
}
export const isSharedItem = (path: string): boolean => anyLists(path, (one) => one.sharedItems)
export const hasOwnLink = (path: string): boolean => anyLists(path, (one) => one.linkedItems)
export const isWebNote = (path: string): boolean => /\.url$/i.test(path)
export function syncedIds(path: string): { space: string; note: string } | null {
  const holder = spaceAt(path)
  const space = holder ? remoteIdFor(holder.root) : null
  const note = idOf(path)
  return space && note ? { space, note } : null
}
export function canShareItem(path: string | null | undefined): boolean {
  if (!path || isWebNote(path)) return false
  const space = spaceAt(path)
  return !!space && canShare(space) && !!idOf(path)
}
function pageRoleAt(path: string): SpaceRole | null {
  const at = syncedIds(path)
  if (!at) return null
  const held = sharedWithYou.items.filter((one) => {
    if (one.space.id !== at.space) return false
    const root = one.id === at.note ? path : one.folder ? syncStore()?.pathOf(one.id) : null
    return !!root && covers(root, path, one.folder)
  })
  return held.some((one) => one.role === 'write') ? 'write' : held.length ? 'read' : null
}
function refuses(path: string, act: 'words' | 'place'): 'read' | 'unguarded' | null {
  const space = spaceAt(path)
  const whole = space ? roleOf(space.root) : 'owner'
  const page = act === 'words' && whole === 'read' ? pageRoleAt(path) : null
  const role = roleFor(act, { whole, page })
  return role === 'read' ? 'read' : role === null ? 'unguarded' : null
}
export function canWriteAt(path: string): boolean {
  return refuses(path, 'place') === null
}
export function canWriteWordsAt(path: string): boolean {
  return refuses(path, 'words') === null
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
  return note.path === null || canWriteWordsAt(note.path)
}
export function reachedByOthers(path: string | null): boolean {
  return reachedAs(path) !== null
}
export function reachedAs(path: string | null): Reach {
  if (path === null) return null
  const space = spaceAt(path)
  return (space && reached(space.root, path)) ?? (isCarried(path) ? 'note' : null)
}
export type Reach = 'space' | 'note' | null
export function reachedByOthersIn(root: string): boolean {
  const space = workspaceView().spaces.find((one) => samePath(one.root, root))
  return !!space && reached(space.root, null) !== null
}
function reached(root: string, path: string | null): Reach {
  const one = heldOf(root)
  const unheard = !one && !account.listed && remoteIdFor(root) !== null
  if (unheard || one?.shared || one?.once || roleOf(root) !== 'owner') return 'space'
  if (path === null && carriedIn(root)) return 'note'
  if (!one?.onceItems.length && !one?.left.length) return null
  return path === null || isMarked(one, root, path) ? 'note' : null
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
  const trusted = carriedNow()
  await api.trustSpace(me, id)
  dropCarried(space.root, trusted)
  await account.loadSpaces().catch(quietly)
}
export function placeOf({ path, shared }: { path: string | null; shared: string | null }): Into {
  if (path !== null) return path
  return shared === null ? HERE : { shared, vault: !!sharedWithYou.rootOf(shared)?.space.vault }
}
export function pastesMarkup(types: readonly string[], text: string): boolean {
  if (types.includes('text/html')) return true
  return /<[a-z][\w:-]*(?:[\s/>]|$)/i.test(text)
}
export const trustsHtmlAt = (path: string | null): boolean => account.guest === null && !reachedByOthers(path)
export const trustsHtmlIn = ({ pasted, shared, path }: NoteDoc): boolean =>
  !pasted && shared === null && trustsHtmlAt(path)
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
  const holder = spaceAt(path)
  const remote = holder && remoteOf(holder.root)
  return (remote?.sharedItems ?? []).flatMap((id) => {
    const at = syncStore()?.pathOf(id)
    return at && remote ? [{ root: at, id, space: remote.id, folder: remote.sharedWithFolder?.includes(id) }] : []
  })
}
export async function mayLeaveShared(paths: readonly string[], intoFolder: string): Promise<boolean | null> {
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
          .catch(quietly)
      : undefined
    const name = shownName(nameOf(lost.root))
    const lose = `${people ?? 'Some'} ${people === 1 ? 'person loses' : 'people lose'} access.`
    return prompt.confirm('names', {
      title: `Move out of the shared ${name}?`,
      ...(people === 0 ? {} : { detail: lose }),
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
const typeOf = (name: string) => mimeOfPath(name) ?? UNKNOWN_TYPE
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
  private find(id: string): { item: SharedItem; note: SharedTreeNote | undefined } | null {
    const own = this.items.find((one) => one.id === id)
    for (const item of own ? [own] : this.items) {
      const note = this.trees[item.id]?.notes.find((one) => one.id === id)
      if (own || note) return { item, note }
    }
    return null
  }
  rootOf(id: string): SharedItem | null {
    return this.find(id)?.item ?? null
  }
  private nameOf(id: string): string | null {
    const found = this.find(id)
    return found && (found.item.id === id ? found.item.name : (found.note?.title ?? null))
  }
  below(item: SharedItem): SharedTreeNote[] {
    return (this.trees[item.id]?.notes ?? []).filter((one) => one.id !== item.id)
  }
  crumbs(id: string): SharedCrumb[] {
    const { item, note } = this.find(id) ?? {}
    if (!item || !note || note.id === item.id) return []
    const out: SharedCrumb[] = [{ name: sharedName(item), id: item.id }]
    const parts = note.path.split('/')
    for (let at = 1; at < parts.length; at++) {
      const folder = parts.slice(0, at).join('/')
      const head = this.trees[item.id]?.notes.find((one) => one.kind !== 'file' && headsFolder(one.path) === folder)
      if (head?.id === note.id) break
      out.push({ name: head ? shownName(head.title) : (parts[at - 1] ?? folder), id: head?.id ?? null })
    }
    return [...out, { name: shownName(note.title), id: null }]
  }
  async openIn(id: string) {
    const { item, note } = this.find(id) ?? {}
    if (item?.id === id) await this.open(item)
    else if (item && note) await this.openBelow(item, note)
  }
  mayMake(item: SharedItem): boolean {
    return item.role === 'write' && item.path.includes('/') && (item.folder ?? headsFolder(item.path) !== null)
  }
  makeNote(item: SharedItem): Promise<void> {
    return pressLoaded(sharedTree).then((one) => one.makeNote(this, item))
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
  async handOut(fromId: string, src: string, keep: Keep): Promise<void> {
    if (!account.signIn) return
    const bytes = await api.sharedFile(account.signIn, fromId, src, true).catch((error: unknown) => {
      refused(error, 'That file could not be read')
      return null
    })
    if (!bytes) return
    const name = nameOf(src) || 'file'
    await keep(name, bytes, typeOf(name))
  }
  private looking = new Map<string, Promise<SharedTree | null>>()
  ask(id: string, signIn: SignIn): Promise<SharedTree | null> {
    const asked = api.sharedTree(signIn, id).catch((error: unknown) => {
      quietly(error)
      return null
    })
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
    const found = await Promise.all(items.map((item) => this.looking.get(item.id) ?? this.ask(item.id, signIn)))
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
    else if (keep && !this.opening) await this.handOut(item.id, note.path, keep)
  }
  follow(fromId: string, target: string, keep?: Keep): Promise<void> {
    return pressLoaded(sharedTree).then((one) => one.follow(this, fromId, target, keep))
  }
  private asking: (() => void) | undefined
  private readonly listings = new InOrder()
  mayWrite(id: string): boolean {
    return this.rootOf(id)?.role === 'write'
  }
  get byOwner(): { owner: string; items: SharedItem[] }[] {
    const owners = new Set(this.items.map((one) => one.owner.name))
    return [...owners].map((owner) => ({ owner, items: this.items.filter((one) => one.owner.name === owner) }))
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
    } catch (error) {
      quietly(error)
      if (newest()) this.keepAsking()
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
  knows(item: SharedItem) {
    this.items = [item, ...this.items.filter((one) => one.id !== item.id)]
  }
  async show(item: SharedNote) {
    const { signIn } = account
    if (!signIn) throw new Left()
    const held = workspaceView().showingShared(item.id)
    const { content } = held ? { content: '' } : await api.readNote(signIn, item.id)
    workspaceView().openShared(item, content)
  }
  async open(item: SharedNote) {
    if (!account.signIn || this.opening) return
    this.opening = item.id
    try {
      await this.show(item)
    } catch (error) {
      refused(error, 'That note could not be opened')
      await this.load()
    } finally {
      this.opening = null
    }
  }
  async leave(item: SharedItem) {
    const { signIn } = account
    if (!signIn) return
    try {
      await api.leaveShared(signIn, item.id)
    } catch (error) {
      await this.load()
      if (this.find(item.id)) sayNotice(message(error, `${sharedName(item)} could not be removed from your list`))
      return
    }
    this.listings.past()
    this.items = this.items.filter((one) => one.id !== item.id)
    for (const { id } of [item, ...this.below(item)]) workspaceView().sharedAs(id, null)
  }
}
export const sharedName = (item: SharedItem): string => rowName(item.name, !!item.folder)
function refused(error: unknown, words: string) {
  sayNotice(turnedDown(error) ? 'No access' : message(error, words))
}
export const sharedWithYou = new SharedWithYou()
account.forgetWithSession(() => sharedWithYou.forget())
