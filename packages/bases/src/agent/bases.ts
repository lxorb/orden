import { frontMatterList, isPropertyName } from '@orden/markdown/front-matter'
import { type ListItem, writeList, writeProperty } from '@orden/markdown/property-edits'
import { blankView } from '../answer'
import { readSort } from '../base-file'
import { type Node, parseExpression } from '../expr/parse'
import { readFilter } from '../filter'
import { bare, held, isNoteProperty, isPlain, type Plain, word } from '../plain'
import { fillTemplate, withoutTemplateKeys } from '../templates'
import type { Base, Context, Filter, RowKinds, Sort, View } from '../types'
import { AgentError } from './error'

const refuse = (message: string) => new AgentError('bad_arguments', message)
function keyOf(name: string): string | null {
  const key = bare(name)
  return isNoteProperty(key) && isPropertyName(key) ? key : null
}
export function rowWords(text: string, ...sets: Plain[]): string {
  const merged: Plain = Object.fromEntries(sets.flatMap(Object.entries))
  if ('tags' in merged) {
    const said = sets.flatMap(({ tags }) =>
      Array.isArray(tags) ? tags.map(String) : typeof tags === 'string' ? tags : [],
    )
    const tags = [...frontMatterList(text, 'tags'), ...said].map((tag) => tag.replace(/^#/, '').trim())
    merged.tags = [...new Set(tags.filter(Boolean))]
  }
  return withProperties(text, merged)
}
const listItem = (value: unknown): ListItem =>
  value === null || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string'
    ? value
    : JSON.stringify(value)
export function withProperties(text: string, properties: Plain): string {
  let after = text
  for (const [name, value] of Object.entries(properties)) {
    const key = keyOf(name)
    if (key === null) throw refuse(`${name} is not a property name`)
    const kind = typeof value === 'boolean' ? 'checkbox' : typeof value === 'number' ? 'number' : 'text'
    const said = Array.isArray(value) || value === null ? null : word(value)
    if (said === undefined) throw refuse(`${key} is words, a number, true or false, a list, or null`)
    const edit = Array.isArray(value)
      ? writeList(after, key, value.map(listItem))
      : writeProperty(after, key, said, kind)
    if (edit) after = after.slice(0, edit.from) + edit.insert + after.slice(edit.to)
  }
  return after
}
const every = (node: Node): Node[] =>
  node.type === 'binary' && node.op === '&&' ? [...every(node.left), ...every(node.right)] : [node]
function required(filter: Filter | undefined): Node[] {
  if (filter === undefined) return []
  if (typeof filter !== 'string') return 'and' in filter ? filter.and.flatMap(required) : []
  try {
    return every(parseExpression(filter))
  } catch {
    return []
  }
}
const named = (node: Node, name: string): boolean => node.type === 'name' && node.name === name
function noteKey(node: Node): string | null {
  if (node.type === 'name') return ['file', 'task', 'this', 'note', 'formula'].includes(node.name) ? null : node.name
  if (node.type === 'member') return named(node.object, 'note') ? node.name : null
  const key = node.type === 'index' && named(node.object, 'note') ? said(node.index) : null
  return typeof key === 'string' ? key : null
}
function said(node: Node | undefined): null | boolean | number | string {
  if (node?.type === 'call' && named(node.callee, 'date')) return said(node.args[0])
  return node?.type === 'literal' ? node.value : null
}
export const NO_TEMPLATE = 'There is no note at the template this view names'
export async function rowTemplate(
  link: string | undefined,
  read: (link: string) => Promise<string | null>,
): Promise<string> {
  const words = link === undefined ? '' : await read(link)
  if (words === null) throw new AgentError('not_found', NO_TEMPLATE)
  return words
}
export function filledTemplate(text: string, title: string, clock: Pick<Context, 'today' | 'now'>): string {
  return withoutTemplateKeys(fillTemplate(text, { title, today: clock.today, time: clock.now.slice(11, 16) }))
}
export function viewNamed(base: Base, name: string | undefined): View | undefined {
  if (name === undefined) return base.views[0]
  const view = base.views.find((one) => one.name === name)
  if (!view) throw new AgentError('not_found', `there is no view called ${name}`)
  return view
}
export function rowPlace(base: Base, view = base.views[0]): { folder?: string; properties: Plain; template?: string } {
  const link = view?.orden.template ?? base.orden.template
  const template = link
    ?.replace(/^\[\[|\]\]$/g, '')
    .replace(/\|.*$/s, '')
    .trim()
  const properties: Plain = {}
  const tags: string[] = []
  let folder: string | undefined
  for (const node of [base.filters, view?.filters].flatMap(required)) {
    if (node.type === 'call' && node.callee.type === 'member' && named(node.callee.object, 'file')) {
      const value = said(node.args[0])
      if (typeof value !== 'string' || node.args.length > 1) continue
      if (node.callee.name === 'inFolder') folder = value
      if (node.callee.name === 'hasTag') tags.push(value.replace(/^#/, ''))
    } else if (node.type === 'binary' && node.op === '==') {
      const { left } = node
      const value = said(node.right)
      const key = noteKey(left)
      if (value === null) continue
      if (key !== null && keyOf(key) === key) properties[key] = value
      else if (left.type === 'member' && left.name === 'folder' && named(left.object, 'file')) folder = String(value)
    }
  }
  if (tags.length) properties.tags = tags
  return {
    ...(folder !== undefined && { folder: folder.replace(/^\/+|\/+$/g, '') }),
    properties,
    ...(template && { template }),
  }
}
export function noteName(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|#^[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .trim()
  return name.replace(/\.+$/, '') || 'Untitled'
}
function words(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw refuse(`say ${name}`)
  return value.trim()
}
function sortOf(value: unknown): Sort {
  const sort = readSort(value)
  if (!sort) throw refuse('a sort is {property, direction: ASC or DESC}')
  return sort
}
function filterOf(value: unknown): Filter {
  const filter = readFilter(value)
  if (filter === null) throw refuse('a filter is an expression, or {and|or|not: [filters]}')
  return filter
}
function orderOf(value: unknown): string[] {
  if (Array.isArray(value) && value.every((one) => typeof one === 'string')) return value
  throw refuse('order is a list of properties')
}
function limitOf(value: unknown): number {
  if (typeof value === 'number' && value > 0) return Math.floor(value)
  throw refuse('limit is a number')
}
function rowsOf(value: unknown): RowKinds {
  if (value === 'notes' || value === 'tasks' || value === 'both') return value
  throw refuse('rows is notes, tasks or both')
}
function set<T extends object, K extends string & keyof T>(
  on: T,
  key: K,
  said: unknown,
  read: (said: unknown) => T[K],
) {
  if (said === null) Reflect.deleteProperty(on, key)
  else if (said !== undefined) on[key] = read(said)
}
function viewWith(view: View, said: Plain): View {
  const next: View = { ...view, orden: { ...view.orden }, options: { ...view.options } }
  if (said.type !== undefined) next.type = words(said.type, 'type')
  if (said.name !== undefined) next.name = words(said.name, 'name')
  for (const key of ['filters', 'limit'] as const)
    if (said[key] !== undefined) Reflect.deleteProperty(next.options, key)
  set(next, 'filters', said.filters, filterOf)
  set(next, 'limit', said.limit, limitOf)
  set(next, 'groupBy', [said.groupBy].flat()[0], sortOf)
  if (said.order !== undefined) next.order = orderOf(said.order)
  if (said.sort !== undefined) next.sort = [said.sort].flat().map(sortOf)
  if (said.rows !== undefined) next.orden.rows = rowsOf(said.rows)
  return next
}
function changedView(base: Base, said: unknown, make: (view: View) => View[]): void {
  if (typeof said !== 'string') throw refuse('say which view')
  const view = viewNamed(base, said)
  base.views = base.views.flatMap((one) => (one === view ? make(one) : [one]))
}
function newlyNamed(base: Base, view: View): View {
  if (!view.name) throw refuse("say the view's name")
  if (base.views.some((one) => one.name === view.name)) throw refuse(`there is a view called ${view.name} already`)
  return view
}
const OPS: Record<string, (base: Base, said: Plain) => void> = {
  add_view(base, said) {
    base.views.push(newlyNamed(base, viewWith(blankView(), said)))
  },
  edit_view(base, said) {
    changedView(base, said.view ?? said.name, (view) => {
      const made = viewWith(view, { ...said, name: said.view === undefined ? undefined : said.name })
      return [made.name === view.name ? made : newlyNamed(base, made)]
    })
  },
  remove_view(base, said) {
    changedView(base, said.view ?? said.name, () => [])
  },
  set_filter(base, { view, filter }) {
    if (view === undefined) {
      delete base.kept.filters
      if (filter === null) delete base.filters
      else base.filters = filterOf(filter)
    } else changedView(base, view, (one) => [viewWith(one, { filters: filter })])
  },
  add_formula(base, said) {
    base.formulas[words(said.name, 'name')] = words(said.formula, 'formula')
  },
  add_property(base, { name, displayName }) {
    const key = words(name, 'name')
    const kept = held(base.properties, key) ?? { kept: {} }
    base.properties[key] = typeof displayName === 'string' && displayName ? { ...kept, displayName } : kept
  },
}
const MOST_OPS = 500
export function editedBase(base: Base, ops: unknown): Base {
  if (!Array.isArray(ops) || !ops.length) throw refuse('ops is a list of edits')
  if (ops.length > MOST_OPS) throw refuse(`at most ${MOST_OPS} ops a call`)
  const next: Base = {
    ...base,
    views: [...base.views],
    formulas: { ...base.formulas },
    properties: { ...base.properties },
    kept: { ...base.kept },
  }
  for (const raw of ops) {
    if (!isPlain(raw)) throw refuse('an op is an object with op')
    const op = held(OPS, String(raw.op))
    if (!op)
      throw refuse(
        `op is ${Object.keys(OPS)
          .join(', ')
          .replace(/, (?=\w+$)/, ' or ')}`,
      )
    op(next, raw)
  }
  return next
}
