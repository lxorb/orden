import type { ChatPlace, ChatPlaces, ChatPlacesHeard, Entry } from '@orden/contracts'
import { CHAT_EXTENSION, chatOf, chatText } from '@orden/chats'
import { untrack } from 'svelte'
import { isRetiredChat } from '../../documents/src/api'
import type { FileOp } from '../../file-ops/src/api'
import { writeNewNote } from '../../file-writes/src/api'
import { chatsOn } from '../../gates/src/api'
import { unawaited } from '@orden/contracts'
import { asked, invoke, joinPath, spaceHolding, readText, staysInItsSpace } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'
import { workspace } from '../../workspace/src/api'
import { makeChat } from './http'

const isPointer = (path: string) => path.toLowerCase().endsWith(CHAT_EXTENSION)
async function make(folder: string, name: string, category: string | null): Promise<ChatPlace | null> {
  const space = spaceHolding(workspace.spaces, folder)
  const remote = space ? sync.remoteIdFor(space.root) : null
  if (!space || !remote || !(await workspace.takesWritesAt(folder))) return null
  const pointer = await makeChat(remote, category)
  if (!pointer) return null
  const text = chatText(pointer)
  const at = joinPath(folder, await workspace.freeNameOnDisk(folder, `${name}${CHAT_EXTENSION}`))
  const path = await asked(() => writeNewNote(at, text))
  if (path === null) return null
  await workspace.fileCame(path, 'file', null)
  sync.wrote(path)
  unawaited(sync.pass().catch(() => false))
  return { root: space.root, path }
}
async function named(path: string): Promise<string | null> {
  const text = await readText(path)
  return text === null ? null : (chatOf(text)?.chat ?? null)
}
const read = async (path: string): Promise<string | null> =>
  isPointer(path) && (await staysInItsSpace(path)) ? named(path) : null
function pointerPaths(entry: Entry | null, out: string[] = []): string[] {
  for (const child of entry?.children ?? []) {
    if (child.is_dir) pointerPaths(child, out)
    else if (isPointer(child.name)) out.push(child.path)
  }
  return out
}
const notListed = (entry: Entry): string[] => (entry.unlisted ? [entry.path] : entry.children.flatMap(notListed))
interface Walked {
  readonly pointers: readonly { path: string; chat: string }[]
  readonly unread: readonly string[]
}
async function walk(root: string, showHidden: boolean): Promise<Walked> {
  const tree = await invoke('read_tree', { root, options: { showHidden } }).catch(() => null)
  if (!tree) return { pointers: [], unread: [root] }
  const read = await Promise.all(pointerPaths(tree).map(async (path) => ({ path, chat: await named(path) })))
  return {
    pointers: read.flatMap(({ path, chat }) => (chat ? [{ path, chat }] : [])),
    unread: [...notListed(tree), ...read.flatMap(({ path, chat }) => (chat ? [] : [path]))],
  }
}
async function under(path: string, unread: (path: string) => void): Promise<string[]> {
  const own = await read(path)
  if (own) return [own]
  const walked = await walk(path, true)
  const holes = isPointer(path) ? [path] : walked.unread
  for (const hole of holes) if (await staysInItsSpace(hole)) unread(hole)
  const stay = await Promise.all(walked.pointers.map((one) => staysInItsSpace(one.path)))
  return walked.pointers.filter((_, at) => stay[at]).map((one) => one.chat)
}
async function left(unread: (path: string) => void): Promise<string[] | null> {
  await workspace.spacesKnown()
  const found: string[] = []
  for (const space of workspace.spaces) {
    const walked = await walk(space.root, true)
    const [hole] = walked.unread
    if (hole !== undefined) {
      unread(hole)
      return null
    }
    found.push(...walked.pointers.map((one) => one.chat))
  }
  return found
}
async function find(
  rank: (chat: string, place: ChatPlace) => number,
  unread: (path: string) => void,
): Promise<Map<string, ChatPlace>> {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and handed back in this call
  const found = new Map<string, ChatPlace>()
  for (const space of workspace.spaces) {
    const walked = await walk(space.root, false)
    walked.unread.forEach(unread)
    for (const { path, chat } of walked.pointers) {
      if (!(await staysInItsSpace(path))) continue
      const place = { root: space.root, path }
      const held = found.get(chat)
      if (!held || rank(chat, place) > rank(chat, held)) found.set(chat, place)
    }
  }
  return found
}
function follow(heard: ChatPlacesHeard): void {
  $effect.root(() => {
    $effect(() => {
      if (!chatsOn()) return
      const pointers = pointerPaths(workspace.tree)
      const root = workspace.activeSpace?.root ?? null
      untrack(() => heard.seen(root, pointers))
    })
  })
  workspace.fileOps.follow((op: FileOp) => {
    if (op.op === 'created') {
      if (op.kind === 'file' && isPointer(op.path)) heard.moved(null, op.path)
      return
    }
    if (op.op === 'removed') {
      if (op.kind === 'file' && isPointer(op.path)) heard.moved(op.path, null)
      else if (op.kind !== 'file') heard.lookAgain()
      return
    }
    if (op.kind === 'file') {
      if (isPointer(op.from) || isPointer(op.to)) heard.moved(op.from, op.to)
      return
    }
    heard.folderMoved(op.from, op.to)
    heard.lookAgain()
  })
}
export const placesHere: ChatPlaces = {
  rootHolding: (path) => spaceHolding(workspace.spaces, path)?.root ?? null,
  rootOf: (space) => workspace.spaces.find((one) => sync.remoteIdFor(one.root) === space)?.root ?? null,
  remoteOf: (root) => sync.remoteIdFor(root),
  noteId: (path) => sync.tracked(path)?.id ?? null,
  nudge: (space) => sync.nudge({ space }),
  retired: (chat) => isRetiredChat(chat),
  find,
  read,
  make,
  under,
  left,
  follow,
}
