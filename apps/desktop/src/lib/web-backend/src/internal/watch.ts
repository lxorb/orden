import { untilLoaded } from '@orden/contracts'
import type { Listed, SpaceChange } from '../../../crate/src/api'
import { joinPath, keptShaped, log } from '../../../platform/src/api'
import { idOf } from './folder'
import { mountOf, rootAt } from './roots'

export async function mountedFor(root: string): Promise<boolean> {
  if (mountOf(root)) return true
  if (!keptShaped(root)) return false
  const { keptSpaces } = await untilLoaded(() => import('./spaces'))
  await keptSpaces().catch((error: unknown) => {
    log('warn', `spaces: the kept ones cannot be listed: ${String(error)}`)
  })
  return mountOf(root) !== null
}
export function hearInternal(
  root: string,
  heard: (news: { changes: SpaceChange[]; scan: boolean }) => void,
): (() => void) | null {
  const mount = rootAt(root)
  if (!mount) return null
  const at = (path: string) => joinPath(root, path)
  const unhear = mount.folder.heard((changes) => {
    heard({
      changes: changes.map((change) => ({
        ...change,
        ...(change.kind === 'renamed' ? { from: at(change.from) } : {}),
        path: at(change.path),
      })),
      scan: false,
    })
  })
  const unread = mount.folder.readable(() => {
    heard({ changes: [], scan: true })
  })
  return () => {
    unhear()
    unread()
  }
}
export async function listInternal(root: string): Promise<Listed[] | null> {
  if (!(await mountedFor(root))) return null
  const mount = rootAt(root)
  if (!mount) return null
  return (await mount.folder.list()).map(({ path, entry }) => ({
    path: joinPath(root, path),
    dir: !entry.key,
    size: entry.size,
    mtime: entry.modified,
    id: idOf(entry.key),
  }))
}
export async function listedUnder(root: string): Promise<{ path: string; dir: boolean }[] | null> {
  const kept = (await mountedFor(root)) ? mountOf(root) : null
  if (!kept && keptShaped(root)) throw new Error(`${root} is a space kept here, not mounted`)
  if (!kept) return null
  const top = kept.inside ? `${kept.inside}/` : ''
  return (await kept.mount.folder.list()).flatMap(({ path, entry }) =>
    path.startsWith(top) && path !== kept.inside ? [{ path: path.slice(top.length), dir: !entry.key }] : [],
  )
}
