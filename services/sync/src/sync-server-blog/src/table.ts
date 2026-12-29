import type { Base, Row } from '@orden/bases'
import { clockOf, queryBase, readBase } from '@orden/bases/agent'
import { linkContext } from '@orden/bases/links'
import { escape, type Note } from '../../sync-server/src/api'
import { baseRowsOf, isMarkdown, wordsNotesIn } from '../../sync-server-engine/src/api'
import { type Around, type Drawn, linkTo, publicText, stemOf } from './around'
import { titled } from './markdown'

const MOST_READ = 1000
const MOST_SHOWN = 500
async function rowsOf({ env, space, shut }: Around): Promise<Row[]> {
  const notes = await wordsNotesIn(env, space.id, MOST_READ)
  return baseRowsOf(
    env,
    space,
    notes.filter((one) => isMarkdown(one.path) && !shut(space.id, one.path)),
    publicText,
  )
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
