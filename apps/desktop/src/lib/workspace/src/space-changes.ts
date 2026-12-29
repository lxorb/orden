import { needPort, sayNotice, type SpaceDropped, type SpaceLook } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { roleAsked } from '../../sharing/src/api'
import { binned, identifier, log, isDesktop, isRecord, nameOf, samePath, invoke, windows } from '../../platform/src/api'
import { spaceDeleted } from './space-deleted'
import { forgetHome, homeOf, leftBy, leftByAnother, leftGone, leftMoved, meetsByName } from '../../left-spaces/src/api'
import type { Space } from './workspace.svelte'
import type { Listing } from './undoing'
import { firstShown, isAnothers, sameName } from './spaces.svelte'
import { failed } from './notices.svelte'
import { services } from './services'
import type { Workspace } from './services'

export type HoldsSpaces = Pick<
  Workspace,
  | 'spaces'
  | 'heldSpaces'
  | 'changeSpaces'
  | 'activeSpaceId'
  | 'tree'
  | 'notes'
  | 'sets'
  | 'archivedSpaces'
  | 'fileMoved'
  | 'fileGone'
  | 'holdingUnder'
  | 'close'
  | 'twinOf'
  | 'formerId'
  | 'showSpace'
  | 'loadTree'
>
export function refused(error: unknown): null {
  sayNotice(error instanceof Error ? error.message : String(error))
  return null
}
export function moveSpace(ws: HoldsSpaces, id: string, beforeId: string | null): boolean {
  return reorder(ws, (all) => {
    const moving = all.filter((space) => space.id === id)
    const rest = all.filter((space) => space.id !== id)
    const at = beforeId ? rest.findIndex((space) => space.id === beforeId) : rest.length
    return at < 0 ? all : [...rest.slice(0, at), ...moving, ...rest.slice(at)]
  })
}
function reorder(ws: HoldsSpaces, make: (all: Space[]) => Space[]): boolean {
  const before = ws.spaces
  ws.changeSpaces(make)
  return ws.spaces.some((space, index) => space.id !== before[index]?.id)
}
export function applySpaceOrder(ws: HoldsSpaces, roots: string[]): boolean {
  const at = (root: string) => {
    const index = roots.findIndex((one) => samePath(one, root))
    return index < 0 ? Number.MAX_SAFE_INTEGER : index
  }
  return reorder(ws, (all) => [...all].sort((a, b) => at(a.root) - at(b.root)))
}
export async function adoptSpace(ws: HoldsSpaces, name: string, fresh = false, home?: string): Promise<string> {
  const who = account.accountId
  const isOwn = (root: string) => home !== undefined && !leftByAnother(root, who) && homeOf(root, who) === home
  const hidden = (root: string) => ws.heldSpaces.some((one) => one.removed !== undefined && samePath(one.root, root))
  const fits = (root: string) => !hidden(root) && (fresh ? isOwn(root) : meetsByName(root, who))
  const existing = fresh ? undefined : ws.spaces.find((space) => space.name === name && fits(space.root))
  if (existing) return existing.root
  const created =
    (await keptFolder(name.trim(), fits)) ?? (await invoke('create_space', { name: await freeName(ws, name) }))
  if (!ws.spaces.some((space) => samePath(space.root, created.path))) {
    const asked = name.trim()
    const shown = !sameName(created.name, asked) && (await heldByAnother(asked)) ? asked : created.name
    const space = listedAt(ws, shown, created.path)
    windows.say('spaces-again')
    if (!ws.activeSpaceId) await ws.showSpace(space.id)
  }
  return created.path
}
export async function freeName(ws: HoldsSpaces, name: string): Promise<string> {
  const asked = name.trim()
  if (!isDesktop) return asked
  const onDisk = (await invoke('list_spaces')).map((one) => one.path)
  const held = [...onDisk, ...ws.heldSpaces.map((one) => one.root)].map(nameOf)
  let free = asked
  for (let next = 2; held.some((one) => sameName(one, free)); next += 1) free = `${asked} ${next}`
  return free
}
function listedAt(ws: HoldsSpaces, name: string, root: string): Space {
  const made = { id: identifier(), name, root }
  const at = (all: readonly Space[]) => all.find((one) => samePath(one.root, root))
  ws.changeSpaces((all) => (at(all) ? all : [...all, made]))
  return at(ws.spaces) ?? made
}
async function heldByAnother(name: string): Promise<boolean> {
  const listed = await invoke('list_spaces').catch(() => null)
  return listed?.some((one) => sameName(one.name, name) && isAnothers(one.path)) ?? false
}
async function keptFolder(
  name: string,
  fits: (root: string) => boolean,
): Promise<{ name: string; path: string } | null> {
  const listed = await invoke('list_spaces')
  return listed.find((one) => one.name === name && fits(one.path)) ?? null
}
export async function addSpace(ws: HoldsSpaces, name: string, from?: string) {
  if (!name.trim()) return
  const created = await freeName(ws, name)
    .then((free) =>
      from === undefined ? invoke('create_space', { name: free }) : invoke('rename_space', { from, name: free }),
    )
    .catch(refused)
  if (!created) return
  forgetHome(created.path)
  const space = listedAt(ws, created.name, created.path)
  windows.say('spaces-again')
  await ws.showSpace(space.id)
  return space
}
export async function renameSpace(ws: HoldsSpaces, id: string, name: string, refuse = refused) {
  const space = ws.spaces.find((entry) => entry.id === id)
  if (!space || !name.trim()) return
  if (isDesktop && ws.heldSpaces.some((one) => one.id !== id && sameName(nameOf(one.root), name.trim()))) {
    refuse(new Error('a space with that name already exists'))
    return
  }
  const done = { moved: false }
  await ws.holdingUnder(space.root, async () => {
    const renamed = await invoke('rename_space', {
      from: space.root,
      name: name.trim(),
    }).catch(refuse)
    if (!renamed) return
    await livesAt(ws, space, renamed)
    done.moved = true
  })
  if (!done.moved) {
    failed.tell('Not done', () => void renameSpace(ws, id, name))
    return
  }
  if (ws.activeSpaceId === id) await ws.loadTree()
}
export async function livesAt(
  ws: HoldsSpaces,
  { id, root: from }: Space,
  { name, path }: { name: string; path: string },
) {
  ws.changeSpaces((all) => all.map((one) => (one.id === id ? { id, name, root: path } : one)))
  if (ws.archivedSpaces.has(from)) {
    ws.archivedSpaces.set(from, false)
    ws.archivedSpaces.set(path, true)
  }
  leftMoved(from, path)
  await ws.fileMoved(from, path, 'space')
}
export async function deleteSpace(ws: HoldsSpaces, id: string, keep = false, ended?: () => void): Promise<boolean> {
  const space = ws.spaces.find((entry) => entry.id === id)
  if (!space) return false
  const { sync } = await import('../../sync-store/src/api')
  const end = keep ? null : await sync.ending(space.root, await roleAsked(space.root))
  const held = account.signedIn ? await accountHoldsSpace(space.root, keep) : null
  const gone = await binned(invoke, space.root, { kind: 'space', ...(held ? { held } : {}) })
    .then(({ made }) => ({ back: made?.id }))
    .catch((error: unknown) => {
      if (!keep) return refused(error)
      log('warn', `space not deleted: ${space.root} - ${String(error)}`)
      return null
    })
  if (!gone) return false
  if (gone.back === undefined) leftGone(space.root)
  await spaceGone(ws, space, gone.back, ended, end?.owe)
  await end?.tell()
  return true
}
export function cameBack(saved: unknown, spaces: readonly Space[], from: string, at: string): unknown[] {
  const gone: unknown[] = Array.isArray(saved) ? saved : []
  const was = gone.find(
    (one) =>
      isRecord(one) &&
      typeof one.root === 'string' &&
      samePath(one.root, from) &&
      !spaces.some((held) => held.id === one.id),
  )
  return isRecord(was) ? [{ ...was, root: at }, ...gone.filter((one) => one !== was)] : gone
}
export async function dropSpace(ws: HoldsSpaces, root: string, look: SpaceLook): Promise<SpaceDropped> {
  const space = ws.heldSpaces.find((entry) => samePath(entry.root, root))
  const of = leftBy(root)
  if (!space || of === null) return null
  if (!(await needPort('backend.web').invoke<boolean>('drop_space', { path: space.root, look, of }))) return null
  return async () => {
    ws.changeSpaces((all) => all.filter((one) => one.id !== space.id))
    leftGone(root)
    await spaceGone(ws, space)
  }
}
async function spaceGone(ws: HoldsSpaces, space: Space, back?: string, ended?: () => void, owe?: () => void) {
  await leavesList(
    ws,
    space,
    () => {
      owe?.()
      ws.changeSpaces((all) => all.filter((entry) => entry.id !== space.id))
      spaceDeleted(space.root, back)
      ws.archivedSpaces.set(space.root, false)
    },
    back,
    ended,
  )
}
export async function leavesList(
  ws: HoldsSpaces,
  { id, root }: Space,
  write: () => void,
  back?: string,
  ended?: () => void,
) {
  await ws.fileGone(root, 'space', back)
  write()
  if (ws.activeSpaceId === id) {
    ws.activeSpaceId = firstShown(ws)
    ws.tree = null
    if (ws.activeSpaceId) await ws.showSpace(ws.activeSpaceId)
  }
  await (await import('./sets.svelte')).sets.gone(id, ended)
}
export async function mayEndSpace(ws: HoldsSpaces, id: string): Promise<(() => void) | null> {
  const shown = ws.sets.tabsOf(id)
  const tabs = [...shown, ...shown.flatMap((tab) => ws.twinOf(tab.id) ?? [])]
  if (!tabs.some((tab) => tab.kind === 'terminal')) return () => undefined
  return await services().mayEnd(tabs)
}
async function accountHoldsSpace(root: string, deleted: boolean): Promise<Listing | null> {
  const { sync } = await import('../../sync-store/src/api')
  const id = sync.remoteIdFor(root)
  if (id === null) return null
  const held = deleted ? account.deletedSpaces.includes(id) : account.space(id)?.role === 'owner'
  if (!held) return null
  const { accountHoldsAll } = await import('./undoing')
  return accountHoldsAll(root)
}
