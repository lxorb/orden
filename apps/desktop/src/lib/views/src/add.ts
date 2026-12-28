import { type Base, held, nextId, noteValues, rowsInBase, todayOf, type Value } from '@orden/bases'
import { type Into, pathOf } from '@orden/contracts'
import { noteName, plainValue, rowPlace, withProperties } from '@orden/bases/agent'
import { asked, joinPath, insideOnly, folderOf, insideSpace } from '../../platform/src/api'
import { contextFor } from './context'
import { nowHere } from './days'
import { homeOf, templatePath, templateWords } from './templates'
import { rows } from '../../rows/src/api'
import { workspace } from '../../workspace/src/api'
import { writeNewNote } from '../../file-writes/src/api'

export interface NewNote {
  title?: string
  properties?: Record<string, Value>
  template?: string | null
  open?: boolean
}
async function idFor(base: Base, space: { root: string }): Promise<Record<string, string>> {
  const id = base.orden.id
  if (!id || !(await rows.readSoon())) return {}
  const mine = rows.of(space.root)
  const context = contextFor({ rows: mine, today: todayOf(), now: nowHere() })
  const own = rowsInBase(base, mine, context)
  return own.partial ? {} : { [id.property]: nextId(own.rows, id.property, id.prefix) }
}
function frontValue(value: Value): unknown {
  if (Array.isArray(value)) return value.map(frontValue)
  if (value === null || typeof value !== 'object' || !('kind' in value) || value.kind !== 'link')
    return plainValue(value)
  const { target, display } = value
  if (typeof target !== 'string') return plainValue(value)
  return typeof display === 'string' && display ? `[[${target}|${display}]]` : `[[${target}]]`
}
export const askedProperties = (asked: Record<string, Value> = {}): Record<string, unknown> =>
  Object.fromEntries(Object.entries(asked).map(([name, value]) => [name, frontValue(value)]))
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function listed(value: unknown): unknown[] {
  if (Array.isArray(value)) return value as unknown[]
  return value === undefined || value === null ? [] : [value]
}
export function joinedProperties(...layers: readonly Record<string, unknown>[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const layer of layers) {
    for (const [name, value] of Object.entries(layer)) {
      const now = held(out, name)
      if (!Array.isArray(now) && !Array.isArray(value)) {
        out[name] = value
        continue
      }
      const all = [...listed(now), ...listed(value)]
      out[name] = all.filter((one, at) => all.findIndex((other) => sameValue(one, other)) === at)
    }
  }
  return out
}
export function withTemplate(words: string, props: Record<string, unknown>): Record<string, unknown> {
  if (!words.startsWith('---')) return props
  const own = noteValues(words)
  const lists = Object.fromEntries(
    Object.keys(props).flatMap((name) => {
      const value = own[name]
      return Array.isArray(value) ? [[name, frontValue(value)]] : []
    }),
  )
  return joinedProperties(lists, props)
}
export async function addNote(base: Base, at: number, home: Into, made: NewNote = {}): Promise<string | null> {
  const space = homeOf(home)
  if (!space) return null
  const file = pathOf(home)
  const view = base.views[at]
  const place = rowPlace(base, view)
  const folder = place.folder !== undefined && place.folder !== '' ? insideOnly(place.folder, space.root) : undefined
  if (folder === null) return null
  const dir = folder !== undefined ? insideSpace(space.root, folder) : file ? folderOf(file) : space.root
  const title = noteName(made.title ?? 'Untitled')
  const name = await workspace.freeNameOnDisk(dir, `${title}.md`)
  const link = made.template === undefined ? place.template : made.template
  const words = link ? await templateWords(await templatePath(link, space), name.replace(/\.md$/i, '')) : ''
  if (words === null) return null
  const props = withTemplate(words, joinedProperties(place.properties, askedProperties(made.properties)))
  Object.assign(props, await idFor(base, space))
  const text = withProperties(words, props)
  const path = await asked(() => writeNewNote(joinPath(dir, name), text, (at) => workspace.undone.made(at)))
  if (path === null) return null
  await workspace.loadTree()
  await workspace.fileCame(path, 'file', null)
  if (made.open !== false) await workspace.open(path)
  return path
}
