import { frontMatterList, isPropertyName } from '@orden/markdown/front-matter'
import { type ListItem, writeList, writeProperty } from '@orden/markdown/property-edits'
import { blankView } from '../answer'
import { type Node, parseExpression } from '../expr/parse'
import { readFilter } from '../filter'
import { bare, held, isNoteProperty, isPlain } from '../plain'
import { fillTemplate, withoutTemplateKeys } from '../templates'
import type { Base, Context, Filter, Sort, View } from '../types'
import { AgentError } from './tasks'

type Args = Record<string, unknown>
function keyOf(name: string): string | null {
  const key = bare(name)
  return isNoteProperty(key) && isPropertyName(key) ? key : null
}
export function rowWords(text: string, ...sets: Args[]): string {
  const merged: Args = {}
  for (const one of sets) Object.assign(merged, one)
  if (sets.some((one) => 'tags' in one)) {
    const tags = [frontMatterList(text, 'tags'), ...sets.map((one) => tagsIn(one.tags))]
      .flat()
      .map((tag) => tag.replace(/^#/, '').trim())
      .filter(Boolean)
    merged.tags = [...new Set(tags)]
  }
  return withProperties(text, merged)
}
function tagsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  return typeof value === 'string' ? [value] : []
}
export function withProperties(text: string, properties: Args): string {
  let after = text
  for (const [name, value] of Object.entries(properties)) {
    const key = keyOf(name)
    if (key === null) throw new AgentError('bad_arguments', `${name} is not a property name`)
    const edit = Array.isArray(value)
      ? writeList(after, key, value.map(listItem))
      : value === null
        ? writeProperty(after, key, null)
        : typeof value === 'boolean'
          ? writeProperty(after, key, String(value), 'checkbox')
          : typeof value === 'number'
            ? writeProperty(after, key, String(value), 'number')
            : typeof value === 'string'
              ? writeProperty(after, key, value)
              : undefined
    if (edit === undefined)
      throw new AgentError('bad_arguments', `${key} is words, a number, true or false, a list, or null`)
    if (edit) after = after.slice(0, edit.from) + edit.insert + after.slice(edit.to)
  }
  return after
}
function listItem(value: unknown): ListItem {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  return typeof value === 'string' ? value : JSON.stringify(value)
}
function every(node: Node): Node[] {
  return node.type === 'logical' && node.op === '&&' ? [...every(node.left), ...every(node.right)] : [node]
}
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
function linkName(link: string | undefined): string | undefined {
  const name = link
    ?.replace(/^\[\[|\]\]$/g, '')
    .split('|')[0]
    ?.trim()
  return name === '' ? undefined : name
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
export function rowPlace(base: Base, view = base.views[0]): { folder?: string; properties: Args; template?: string } {
  const template = linkName(view?.orden.template ?? base.orden.template)
  const properties: Args = {}
  const tags: string[] = []
  let folder: string | undefined
  for (const node of [...required(base.filters), ...required(view?.filters)]) {
    if (node.type === 'call' && node.callee.type === 'member' && named(node.callee.object, 'file')) {
      const value = said(node.args[0])
      if (typeof value !== 'string' || node.args.length > 1) continue
      if (node.callee.name === 'inFolder') folder = value
      if (node.callee.name === 'hasTag') tags.push(value.replace(/^#/, ''))
    } else if (node.type === 'binary' && node.op === '==') {
      const value = said(node.right)
      const key = noteKey(node.left)
      if (value === null) continue
      if (key !== null && keyOf(key) === key) properties[key] = value
      else if (node.left.type === 'member' && node.left.name === 'folder' && named(node.left.object, 'file'))
        folder = String(value)
    }
  }
  folder = folder?.replace(/^\/+|\/+$/g, '')
  if (tags.length) properties.tags = tags
  return {
    ...(folder === undefined ? {} : { folder }),
    properties,
    ...(template === undefined ? {} : { template }),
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
  if (typeof value !== 'string' || !value.trim()) throw new AgentError('bad_arguments', `say ${name}`)
  return value.trim()
}
function sortsOf(value: unknown): Sort[] {
  const list = Array.isArray(value) ? value : value === undefined ? [] : [value]
  return list.map((one) => {
    if (typeof one === 'string') return { property: one, direction: 'ASC' }
    if (!isPlain(one) || typeof one.property !== 'string') {
      throw new AgentError('bad_arguments', 'a sort is {property, direction: ASC or DESC}')
    }
    return {
      property: one.property,
      direction: String(one.direction).toUpperCase() === 'DESC' ? 'DESC' : 'ASC',
    }
  })
}
function filterOf(value: unknown): Filter {
  const filter = readFilter(value)
  if (filter === null) throw new AgentError('bad_arguments', 'a filter is an expression, or {and|or|not: [filters]}')
  return filter
}
function viewWith(view: View, said: Args): View {
  const next: View = { ...view, orden: { ...view.orden }, options: { ...view.options } }
  if (said.type !== undefined) next.type = words(said.type, 'type')
  if (said.name !== undefined) next.name = words(said.name, 'name')
  if (said.filters !== undefined) {
    delete next.options.filters
    if (said.filters === null) delete next.filters
    else next.filters = filterOf(said.filters)
  }
  if (said.order !== undefined) {
    if (!Array.isArray(said.order) || !said.order.every((one) => typeof one === 'string')) {
      throw new AgentError('bad_arguments', 'order is a list of properties')
    }
    next.order = said.order
  }
  if (said.sort !== undefined) next.sort = sortsOf(said.sort)
  if (said.groupBy !== undefined) {
    if (said.groupBy === null) delete next.groupBy
    else {
      const [group] = sortsOf(said.groupBy)
      if (group) next.groupBy = group
    }
  }
  if (said.limit !== undefined) {
    delete next.options.limit
    if (said.limit === null) delete next.limit
    else if (typeof said.limit === 'number' && said.limit > 0) next.limit = Math.floor(said.limit)
    else throw new AgentError('bad_arguments', 'limit is a number')
  }
  if (said.rows !== undefined) {
    if (said.rows !== 'notes' && said.rows !== 'tasks' && said.rows !== 'both') {
      throw new AgentError('bad_arguments', 'rows is notes, tasks or both')
    }
    next.orden.rows = said.rows
  }
  return next
}
function changedView(base: Base, said: unknown, make: (view: View) => View[]): void {
  if (typeof said !== 'string') throw new AgentError('bad_arguments', 'say which view')
  const view = viewNamed(base, said)
  base.views = base.views.flatMap((one) => (one === view ? make(one) : [one]))
}
function newlyNamed(base: Base, view: View): View {
  if (!view.name) throw new AgentError('bad_arguments', "say the view's name")
  if (base.views.some((one) => one.name === view.name))
    throw new AgentError('bad_arguments', `there is a view called ${view.name} already`)
  return view
}
const MOST_OPS = 500
export function editedBase(base: Base, ops: unknown): Base {
  if (!Array.isArray(ops) || !ops.length) throw new AgentError('bad_arguments', 'ops is a list of edits')
  if (ops.length > MOST_OPS) throw new AgentError('bad_arguments', `at most ${MOST_OPS} ops a call`)
  let next: Base = {
    ...base,
    views: [...base.views],
    formulas: { ...base.formulas },
    properties: { ...base.properties },
  }
  for (const raw of ops) {
    if (!isPlain(raw)) throw new AgentError('bad_arguments', 'an op is an object with op')
    switch (raw.op) {
      case 'add_view':
        next.views.push(newlyNamed(next, viewWith(blankView(), raw)))
        break
      case 'edit_view': {
        const said = { ...raw, name: raw.view === undefined ? undefined : raw.name }
        changedView(next, raw.view ?? raw.name, (view) => {
          const made = viewWith(view, said)
          return [made.name === view.name ? made : newlyNamed(next, made)]
        })
        break
      }
      case 'remove_view':
        changedView(next, raw.view ?? raw.name, () => [])
        break
      case 'set_filter': {
        if (raw.view === undefined) {
          next = { ...next, kept: { ...next.kept } }
          delete next.kept.filters
          if (raw.filter === null) delete next.filters
          else next.filters = filterOf(raw.filter)
        } else changedView(next, raw.view, (view) => [viewWith(view, { filters: raw.filter })])
        break
      }
      case 'add_formula':
        next.formulas[words(raw.name, 'name')] = words(raw.formula, 'formula')
        break
      case 'add_property': {
        const name = words(raw.name, 'name')
        const displayName = typeof raw.displayName === 'string' ? raw.displayName : undefined
        next.properties[name] = {
          ...(held(next.properties, name) ?? { kept: {} }),
          ...(displayName ? { displayName } : {}),
        }
        break
      }
      default:
        throw new AgentError(
          'bad_arguments',
          'op is add_view, edit_view, remove_view, set_filter, add_formula or add_property',
        )
    }
  }
  return next
}
