import { holdsCanvas } from '@orden/markdown/canvas'
import { freePath } from '@orden/markdown/paths'
import { hash32 } from '@orden/sync-core'
import { log } from '../../platform/src/api'
import { type Engine, relative } from './engine'
import { folderOf, joined, nameOf, type SpaceState } from './places'
import { FORMER_ASIDE } from './settle'

const STARTS: readonly (readonly [RegExp, string])[] = [
  [/^%PDF-/, '.pdf'],
  [/^.PNG\r\n/, '.png'],
  [/^\xff\xd8\xff/, '.jpg'],
  [/^GIF8/, '.gif'],
  [/^RIFF[^]{4}WEBP/, '.webp'],
  [/^\[InternetShortcut\]/, '.url'],
]
async function endingOf({ disk }: SpaceState, path: string): Promise<string> {
  const seen = await disk.look(path)
  const text = seen.kind === 'text' ? seen.text : null
  const bytes = text === null ? await disk.readBytes(path, 12) : null
  if (text === null && !bytes) throw new Error('it did not read')
  const head = text ?? new TextDecoder('latin1').decode(bytes ?? undefined)
  const known = STARTS.find(([start]) => start.test(head))
  if (known) return known[1]
  if (text === null) return ''
  return holdsCanvas(text) ? '.canvas' : '.md'
}
async function shownAgain(space: SpaceState, from: string, taken: Set<string>): Promise<string> {
  const [, hash = '', left = ''] = FORMER_ASIDE.exec(nameOf(from)) ?? []
  if (space.heldAt(from) || space.inside(from).length) throw new Error('its entry has not moved it yet')
  const entry = [...space.entries.values()].find((one) => hash32(one.id).toString(36) === hash)
  const folder = await space.disk.folder(space.full(from))
  const name =
    (left || space.spelled(entry?.name ?? '')).replace(/^\.+/, '') ||
    `(moving ${hash})${folder ? '' : await endingOf(space, space.full(from))}`
  const to = freePath(
    joined(folderOf(from), name),
    (one) => taken.has(space.key(one)) || space.wantedAt(one).some((id) => id !== entry?.id),
  )
  await space.changes(`:${to}`, { t: 'make', to }, (disk) =>
    disk.move(space.full(from), space.full(to), folder ? 'folder' : 'file'),
  )
  taken.add(space.key(to))
  return to
}
export async function formerAsidesShown(engine: Engine): Promise<void> {
  const { core } = engine
  for (const space of core.spaces.values()) {
    if (!core.firsts.has(space.id) || core.asidesShown.has(space.id)) continue
    const { disk } = space
    const listed = await disk.holds(space.row.root)
    if (!listed) continue
    const paths = listed.flatMap((path) => relative(space.row.root, path, core.world.foldsCase) ?? [])
    const taken = new Set(paths.map((path) => space.key(path)))
    let all = true
    const asides = paths.filter((path) => FORMER_ASIDE.test(nameOf(path)))
    for (const from of asides.sort((a, b) => b.length - a.length)) {
      try {
        const full = space.full(await core.use(() => shownAgain(space, from, taken), space))
        for (const path of [full, ...((await disk.holds(full)) ?? [])])
          await engine.foreign(path, await disk.folder(path))
      } catch (error) {
        all = false
        log('warn', `sync: ${space.full(from)} could not be shown again - ${String(error)}`)
      }
    }
    if (all) await core.use(() => core.showedAsides(space.id), space)
  }
}
