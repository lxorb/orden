import { sayNotice } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { roleAsked } from '../../sharing/src/api'
import {
  identifier,
  log,
  isNative,
  isRecord,
  mustRead,
  samePath,
  invoke,
  windows,
  within,
} from '../../platform/src/api'
import { spaceDeleted } from './space-deleted'
import { forgetHome, homeOf, leftByAnother, leftGone, leftMoved } from '../../left-spaces/src/api'
import type { Space } from './workspace.svelte'
import { firstShown, type HoldsSpaces, sameName, selectSpace, tabSets } from './spaces'
import { services } from './services'

function refused(error: unknown): null {
  sayNotice(error instanceof Error ? error.message : String(error))
  return null
}
export async function adoptSpace(ws: HoldsSpaces, name: string, fresh = false, home?: string): Promise<string> {
  const existing = fresh ? undefined : ws.spaces.find((space) => space.name === name)
  if (existing) return existing.root
  const created =
    (fresh && home === undefined ? null : await keptFolder(name.trim(), fresh ? home : undefined)) ??
    (await invoke<{ name: string; path: string }>('create_space', { name: name.trim() }))
  if (!ws.spaces.some((space) => samePath(space.root, created.path))) {
    const asked = name.trim()
    const shown = !sameName(created.name, asked) && (await heldByAnother(asked)) ? asked : created.name
    const space = listedAt(ws, shown, created.path)
    windows.say('spaces-again')
    if (ws.activeSpaceId) ws.persist()
    else await selectSpace(ws, space.id)
  }
  return created.path
}
function listedAt(ws: HoldsSpaces, name: string, root: string): Space {
  const made = { id: identifier(), name, root }
  const at = (all: readonly Space[]) => all.find((one) => samePath(one.root, root))
  ws.changeSpaces((all) => (at(all) ? all : [...all, made]))
  return at(ws.spaces) ?? made
}
async function heldByAnother(name: string): Promise<boolean> {
  const who = account.user?.id ?? null
  if (isNative || who === null) return false
  const listed = await invoke<{ name: string; path: string }[]>('list_spaces').catch(() => null)
  return listed?.some((one) => sameName(one.name, name) && leftByAnother(one.path, who)) ?? false
}
async function keptFolder(name: string, home?: string): Promise<{ name: string; path: string } | null> {
  const listed = await invoke<{ name: string; path: string }[] | null>('list_spaces')
  const who = account.user?.id ?? null
  return (
    listed?.find(
      (one) =>
        one.name === name && !leftByAnother(one.path, who) && (home === undefined || homeOf(one.path, who) === home),
    ) ?? null
  )
}
export async function addSpace(ws: HoldsSpaces, name: string) {
  if (!name.trim()) return
  const created = await invoke<{ name: string; path: string }>('create_space', {
    name: name.trim(),
  }).catch(refused)
  if (!created) return
  forgetHome(created.path)
  const space = listedAt(ws, created.name, created.path)
  windows.say('spaces-again')
  await selectSpace(ws, space.id)
  return space
}
export async function renameSpace(ws: HoldsSpaces, id: string, name: string) {
  const space = ws.spaces.find((entry) => entry.id === id)
  if (!space || !name.trim()) return
  const done = { moved: false }
  await ws.holdingUnder(space.root, async () => {
    const renamed = await invoke<{ name: string; path: string }>('rename_space', {
      from: space.root,
      name: name.trim(),
    }).catch(refused)
    if (!renamed) return
    const from = space.root
    ws.changeSpaces((all) =>
      all.map((one) => (one.id === id ? { ...one, name: renamed.name, root: renamed.path } : one)),
    )
    if (ws.archivedSpaces.has(from)) {
      ws.archivedSpaces.set(from, false)
      ws.archivedSpaces.set(renamed.path, true)
    }
    leftMoved(from, renamed.path)
    await ws.fileMoved(from, renamed.path, 'space')
    done.moved = true
  })
  if (!done.moved) {
    const { failed } = await import('./notices.svelte')
    failed.tell('Not done', () => void renameSpace(ws, id, name))
    return
  }
  if (ws.activeSpaceId === id) await ws.loadTree()
  ws.persist()
}
export async function deleteSpace(ws: HoldsSpaces, id: string, keep = false, ended?: () => void): Promise<boolean> {
  const space = ws.spaces.find((entry) => entry.id === id)
  if (!space) return false
  const { sync } = await import('../../sync-store/src/api')
  const tellAccount = keep ? null : sync.ending(space.root, await roleAsked(space.root))
  const toAccount = account.signedIn && (await accountHoldsSpace(space.root, keep))
  const gone = await (
    toAccount
      ? invoke('delete_space', { path: space.root }).then(() => ({ back: undefined }))
      : invoke<{ id: string }>('trash_item', { path: space.root, kind: 'space' }).then((entry) => ({
          back: entry.id,
        }))
  ).catch((error: unknown) => {
    if (!keep) return refused(error)
    log('warn', `space not deleted: ${space.root} - ${String(error)}`)
    return null
  })
  if (!gone) return false
  if (toAccount) leftGone(space.root)
  await spaceGone(ws, space, gone.back, ended)
  await tellAccount?.()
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
export async function dropSpace(ws: HoldsSpaces, root: string) {
  const space = ws.heldSpaces.find((entry) => samePath(entry.root, root))
  if (!space) return
  const trash = await mustRead('list_trash')
  const ids = (trash ?? []).filter((one) => within(root, one.from) !== null).map((one) => one.id)
  await invoke('purge_trash', { ids })
  await invoke('delete_space', { path: space.root })
  ws.changeSpaces((all) => all.filter((one) => one.id !== space.id))
  leftGone(root)
  await spaceGone(ws, space)
}
async function spaceGone(ws: HoldsSpaces, space: Space, back?: string, ended?: () => void) {
  const id = space.id
  await ws.fileGone(space.root, 'space', back)
  ws.changeSpaces((all) => all.filter((entry) => entry.id !== id))
  spaceDeleted(space.root, back)
  ws.archivedSpaces.set(space.root, false)
  const fetched =
    tabSets.fetched || ws.setsRead !== undefined || ws.tabs.length ? (await import('./sets.svelte')).sets : null
  if (ws.activeSpaceId === id) {
    ws.activeSpaceId = firstShown(ws)
    ws.tree = null
    if (ws.activeSpaceId) await selectSpace(ws, ws.activeSpaceId)
  }
  await fetched?.gone(id, ended)
  ws.persist()
}
export async function mayEndSpace(ws: HoldsSpaces, id: string): Promise<(() => void) | null> {
  const shown = tabSets.fetched
    ? (await import('./sets.svelte')).sets.tabsOf(id)
    : ws.activeSpaceId === id
      ? ws.tabs
      : []
  const tabs = [...shown, ...shown.flatMap((tab) => ws.twinOf(tab.id) ?? [])]
  if (!tabs.some((tab) => tab.kind === 'terminal')) return () => undefined
  return await services().mayEnd(tabs)
}
async function accountHoldsSpace(root: string, deleted: boolean): Promise<boolean> {
  const { sync } = await import('../../sync-store/src/api')
  const id = sync.remoteIdFor(root)
  if (id === null) return false
  const held = deleted
    ? account.deletedSpaces.includes(id)
    : account.spaces.find((one) => one.id === id)?.role === 'owner'
  if (!held) return false
  const { accountHoldsAll } = await import('./undoing')
  return accountHoldsAll(root, (one, how) => sync.holds(one, how))
}
