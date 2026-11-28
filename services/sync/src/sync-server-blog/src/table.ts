import type { Base, Row } from '@orden/bases'
import { clockOf, queryBase, readBase } from '@orden/bases/agent'
import { linkContext } from '@orden/bases/links'
import { noteRowsOf } from '@orden/scan/rows'
import { metaFromText } from '@orden/sync-core'
import { escape, type Note, shutFor } from '../../sync-server/src/api'
import { noteKey } from '../../sync-server-engine/src/api'
import { type Around, type Drawn, isMarkdown, linkTo, stemOf } from './around'
import { titled } from './markdown'

const MOST_READ = 1000
const AT_ONCE = 32
const MOST_SHOWN = 500
async function rowsOf(around: Around): Promise<Row[]> {
  const { env, space } = around
  const shut = await shutFor(env, space.user_id)
  const { results } = await env.DB.prepare(
    `select id, path, meta, size, updated_at from notes where space_id = ? and deleted = 0 and kind != 'file'
      order by path limit ?`,
  )
    .bind(space.id, MOST_READ)
    .all<Pick<Note, 'id' | 'path' | 'meta' | 'size' | 'updated_at'>>()
  const reading = results.filter((one) => isMarkdown(one.path) && !shut(space.id, one.path))
  const rows: Row[] = []
  for (let at = 0; at < reading.length; at += AT_ONCE) {
    const batch = reading.slice(at, at + AT_ONCE)
    const bodies = await Promise.all(
      batch.map(async (one) => (await env.NOTES.get(noteKey(space.id, one.id)))?.text() ?? ''),
    )
    batch.forEach((one, index) => {
      const read = noteRowsOf(space.name, one.path, bodies[index] ?? '', {
        stamp: { size: one.size, mtime: one.updated_at, ctime: 0 },
        meta: metaFromText(one.meta) ?? null,
      })
      rows.push(...read.filter((row) => row.kind !== 'task'))
    })
  }
  return rows
}
function heading(base: Base, column: string): string {
  const named = base.properties[column]?.displayName
  if (named) return named
  if (column === 'file.name') return 'Name'
  return column.replace(/^(note|file|formula)\./, '')
}
function cell(value: unknown): string {
  if (Array.isArray(value)) return value.map(cell).join(', ')
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return escape(String(value))
  return value && typeof value === 'object' ? escape(JSON.stringify(value)) : ''
}
function named(around: Around, path: string): string {
  const name = escape(stemOf(path))
  const href = linkTo(around, path)
  return href ? `<a href="${escape(href)}">${name}</a>` : name
}
export async function baseNote(around: Around, note: Note, text: string): Promise<Drawn> {
  const title = stemOf(note.path)
  let base: Base
  try {
    base = readBase(text)
  } catch {
    return { title, body: titled('<p class="empty">This database does not read.</p>', title, around.author) }
  }
  const rows = await rowsOf(around)
  const answer = queryBase(base, undefined, rows, { ...clockOf(new Date(), 'UTC'), ...linkContext(rows) }, MOST_SHOWN)
  const order = base.views[0]?.order ?? []
  const columns = order.length ? order : ['file.name']
  const head = `<tr>${columns.map((one) => `<th>${escape(heading(base, one))}</th>`).join('')}</tr>`
  const groups = answer.groups.map((group) => {
    const lines = group.rows.map((row) => {
      const held = row as Record<string, unknown> & { path: string }
      const cells = columns.map((one) => `<td>${one === 'file.name' ? named(around, held.path) : cell(held[one])}</td>`)
      return `<tr>${cells.join('')}</tr>`
    })
    const label = group.key ? `<h2>${escape(group.key)}</h2>` : ''
    return `${label}<div class="reading-table"><table><thead>${head}</thead><tbody>${lines.join('')}</tbody></table></div>`
  })
  const body = answer.total ? groups.join('') : '<p class="empty">No rows.</p>'
  return { title, body: titled(`<div class="base">${body}</div>`, title, around.author) }
}
