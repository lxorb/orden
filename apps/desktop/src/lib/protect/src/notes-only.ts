import { fitted } from '@orden/markdown/paths'
import { syncStore } from '@orden/contracts'
import { invoke, relativeTo, samePath, within } from '../../platform/src/api'
import { protection } from './protection.svelte'
import { lockable, SPACE, type Way } from './ways'

interface Listed {
  path: string
  is_dir: boolean
  unlisted?: boolean
  children?: Listed[]
}
interface Seen {
  files: string[]
  folders: string[]
  blind: string[]
}
interface Plan {
  wide: string[]
  fresh: Record<string, Way>
  wanted: string[]
}
export const OLD_MOST = 400
const OLD_BYTES = 60 * 1024
const running = new Map<string, Promise<void>>()
const settled = new Map<string, string>()

async function seen(root: string): Promise<Seen | null> {
  const tree = await invoke<Listed>('read_tree', {
    root,
    options: { showHidden: false, papers: false, every: true },
  }).catch(() => null)
  if (!tree || tree.unlisted || !samePath(tree.path, root)) return null
  const out: Seen = { files: [], folders: [], blind: [] }
  const walk = (node: Listed): boolean =>
    (node.children ?? []).every((child) => {
      if (within(root, child.path) === null) return false
      const at = relativeTo(root, child.path)
      if (!child.is_dir) return out.files.push(at) > 0
      out.folders.push(at)
      return child.unlisted ? out.blind.push(at) > 0 : walk(child)
    })
  return walk(tree) ? out : null
}
function planned(root: string, ways: Record<string, Way>, found: Seen): Plan | null {
  const keys = Object.keys(ways)
  const wide = keys.filter((key) => key === SPACE || found.folders.some((one) => samePath(one, key, root)))
  if (!wide.length) return null
  const under = (key: string, path: string) => key === SPACE || within(key, path, root) !== null
  if (found.blind.some((one) => wide.some((key) => under(key, one)))) return null
  const deepest = [...wide].sort((a, b) => b.length - a.length)
  const fresh: Record<string, Way> = {}
  const wanted: string[] = []
  for (const file of found.files) {
    const by = deepest.find((key) => under(key, file))
    const way = by === undefined ? undefined : ways[by]
    if (!way) continue
    const own = keys.find((key) => samePath(key, file, root))
    if (own !== undefined) {
      wanted.push(own)
      continue
    }
    if (!lockable(file) || fitted(file) !== file) return null
    fresh[file] = way
    wanted.push(file)
  }
  const meanwhile = { ...ways, ...fresh }
  if (Object.keys(meanwhile).length > OLD_MOST || protection.bytesWith(root, meanwhile) > OLD_BYTES) return null
  return { wide, fresh, wanted }
}
async function landed(root: string, wanted: readonly string[]): Promise<boolean> {
  const space = syncStore()?.remoteIdFor(root)
  if (!space) return true
  await (await import('./synced')).pushWays(root)
  const there = protection.heldThere(root, space)
  return wanted.every((key) => there.includes(key))
}
async function moveOver(root: string): Promise<void> {
  const before = JSON.stringify(protection.ways(root))
  if (before === '{}' || settled.get(root) === before) return
  const found = await seen(root)
  if (!found) return
  const ways = protection.ways(root)
  const plan = planned(root, ways, found)
  if (!plan) {
    settled.set(root, JSON.stringify(ways))
    return
  }
  protection.keyed(root, plan.fresh)
  if (!(await landed(root, plan.wanted))) return
  protection.unkeyed(root, plan.wide)
}
export function notesOnly(root: string): Promise<void> {
  const now = running.get(root)
  if (now) return now
  const run = moveOver(root)
    .catch(() => undefined)
    .finally(() => running.delete(root))
  running.set(root, run)
  return run
}
