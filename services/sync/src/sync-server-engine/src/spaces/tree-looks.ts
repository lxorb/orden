import { metaFromText } from '@orden/sync-core'
import { saysNothing } from '@orden/scan/note'
import { type Env, FRONT_REV, readFront, writeFront } from '../../../sync-server/src/api'
import { noteKey } from '../notes'
import { readIcons, readTints } from './columns'

const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i
const MOST_READ = 100
export interface Looked {
  id: string
  path: string
  meta: string | null
  front: string | null
  front_rev: number | null
}
export interface Look {
  icon?: string
  tint?: string
  bare?: boolean
}
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
function heldBy(path: string): string {
  if (!MARKDOWN.test(path)) return path
  const folder = folderOf(path)
  return folder && nameOf(folder) === nameOf(path).replace(MARKDOWN, '') ? folder : path
}
async function fronts(env: Env, space: string, rows: readonly Looked[]): Promise<Map<string, string>> {
  const stale = rows
    .filter((one) => MARKDOWN.test(one.path) && (one.front === null || (one.front_rev ?? 0) < FRONT_REV))
    .slice(0, MOST_READ)
  const read = await Promise.all(
    stale.map(async (one) => {
      const object = await env.NOTES.get(noteKey(space, one.id)).catch(() => null)
      return [one.id, writeFront(object ? await object.text() : '')] as const
    }),
  )
  return new Map(read)
}
export async function looksOf(
  env: Env,
  space: string,
  rows: readonly Looked[],
  spaceIcons: string | null,
  spaceTints: string | null,
): Promise<{ notes: Map<string, Look>; folders: Map<string, Look> }> {
  const icons = readIcons(spaceIcons ?? '{}')
  const tints = readTints(spaceTints ?? '{}')
  const fresh = await fronts(env, space, rows)
  const notes = new Map<string, Look>()
  const paths = new Set<string>()
  for (const row of rows) {
    paths.add(row.path)
    const read = fresh.get(row.id)
    const front = readFront(read ?? row.front)
    const known = read !== undefined || (row.front_rev ?? 0) >= FRONT_REV
    const meta = MARKDOWN.test(row.path) ? metaFromText(row.meta) : null
    const kept = meta?.icon === undefined ? null : meta
    const folder = heldBy(row.path)
    const icon = kept ? kept.icon : (front.icon ?? icons[folder])
    const tint = kept ? kept['icon-color'] : (front.tint ?? tints[folder])
    const look: Look = {}
    if (icon) look.icon = icon
    if (tint) look.tint = tint
    if (MARKDOWN.test(row.path) && known) {
      look.bare = front.only !== undefined && saysNothing(front.only, nameOf(row.path).replace(MARKDOWN, ''))
    }
    notes.set(row.id, look)
  }
  const folders = new Map<string, Look>()
  for (const key of new Set([...Object.keys(icons), ...Object.keys(tints)])) {
    if (paths.has(key)) continue
    const look: Look = {}
    const icon = icons[key]
    const tint = tints[key]
    if (icon) look.icon = icon
    if (tint) look.tint = tint
    folders.set(key, look)
  }
  return { notes, folders }
}
