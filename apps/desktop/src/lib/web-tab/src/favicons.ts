import { afterQuiet, forget as unkeep, keep } from '../../platform/src/api'
import { keysOf } from '@orden/scan/web-address'
import { drawable, favicons, markOf, type Marks, type Seen } from './pages.svelte'

const MOST_PAGES = 500
const MOST_TEXT = 512 * 1024
const QUIET = 2000
function idOf(picture: string): string {
  let one = 0x811c9dc5
  let two = 0x01000193
  for (let at = 0; at < picture.length; at++) {
    const code = picture.charCodeAt(at)
    one = Math.imul(one ^ code, 2654435761)
    two = Math.imul(two ^ code, 1597334677)
  }
  return (one >>> 0).toString(36) + (two >>> 0).toString(36)
}
export function saw(url: string | null | undefined, picture: string) {
  const keys = keysOf(url)
  if (!keys || !drawable(picture)) return
  const id = idOf(picture)
  const now = Date.now()
  const same = keys.every((key) => favicons.seen(key)?.[0] === id)
  for (const key of keys) favicons.fresh.set(key, [id, now])
  if (same) return
  if (!(id in favicons.kept.value.sizes)) favicons.unwritten.set(id, picture)
  favicons.pictures.set(id, picture)
  favicons.changed++
  later()
}
export function forget(url: string | null | undefined) {
  const keys = keysOf(url)
  if (!keys?.some((key) => favicons.seen(key))) return
  for (const key of keys) favicons.fresh.set(key, null)
  favicons.changed++
  later()
}
function within(pages: [string, Seen][], sizes: Record<string, number>): Marks {
  let text = 0
  const holds = new Set<string>()
  const kept = pages
    .sort(([, one], [, other]) => other[1] - one[1])
    .slice(0, MOST_PAGES)
    .filter(([, [id]]) => {
      if (!holds.has(id)) text += sizes[id] ?? 0
      if (text <= MOST_TEXT) holds.add(id)
      return text <= MOST_TEXT
    })
  return {
    pages: Object.fromEntries(kept),
    sizes: Object.fromEntries(Object.entries(sizes).filter(([id]) => holds.has(id))),
  }
}
export const later = afterQuiet(() => write(), QUIET, QUIET)
function write() {
  const { kept, pictures, unwritten } = favicons
  const fresh = [...favicons.fresh]
  const wanted = new Set(fresh.map(([, one]) => one?.[0]))
  const added = [...unwritten].filter(([id, picture]) => wanted.has(id) && keep(markOf(id), picture))
  favicons.fresh.clear()
  unwritten.clear()
  let known: string[] = []
  kept.change((held) => {
    const pages = new Map<string, Seen | null>([...Object.entries(held.pages), ...fresh])
    const sizes = { ...held.sizes, ...Object.fromEntries(added.map(([id, picture]) => [id, picture.length])) }
    known = Object.keys(sizes)
    return within(
      [...pages].filter((page): page is [string, Seen] => page[1] !== null),
      sizes,
    )
  })
  const { pages, sizes } = kept.value
  for (const id of known) if (!(id in sizes)) unkeep(markOf(id))
  const shown = new Set(Object.values(pages).map(([id]) => id))
  for (const id of pictures.keys()) if (!shown.has(id)) pictures.delete(id)
}
