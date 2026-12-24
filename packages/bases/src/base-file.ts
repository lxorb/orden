import {
  isCollection,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  type Document,
  type Node,
  parseDocument,
  visit,
  type YAMLMap,
} from 'yaml'
import { BasesError } from './errors'
import { readFilter } from './filter'
import { held, isPlain, mapped, type Plain, plainAt, present, rest, word, wordsAt } from './plain'
import type { Base, OrdenBase, OrdenProperty, OrdenView, PropertyConfig, SelectOption, Sort, View } from './types'

export type Shape<T> = { [K in Exclude<keyof T, 'kept'>]-?: (raw: unknown) => T[K] | undefined }
export function readAs<T>(shape: Shape<T>, raw: unknown): T & { kept: Plain } {
  const plain = plainAt(raw)
  const read = mapped(shape as Record<string, (raw: unknown) => unknown>, (one, key) => one(plain[key]))
  const known = Object.entries(read).filter(([, value]) => value !== undefined)
  return { ...Object.fromEntries(known), kept: rest(plain, Object.keys(shape)) } as T & { kept: Plain }
}
export const writtenAs = (shape: object, value: { kept?: Plain }, changed: Plain = {}): Plain => ({
  ...present(Object.keys(shape).map((key) => [key, held({ ...value, ...changed }, key)])),
  ...value.kept,
})
const scalar = (value: unknown): string => word(value) ?? ''
export function readSort(raw: unknown): Sort | undefined {
  if (typeof raw === 'string') return { property: raw, direction: 'ASC' }
  if (!isPlain(raw) || typeof raw.property !== 'string') return undefined
  return {
    property: raw.property,
    direction: String(raw.direction).toUpperCase() === 'DESC' ? 'DESC' : 'ASC',
  }
}
const keptIfAny = <T extends { kept: Plain }>({ kept, ...read }: T): Omit<T, 'kept'> & { kept?: Plain } =>
  Object.keys(kept).length ? { ...read, kept } : read
const flag = (raw: unknown) => (typeof raw === 'boolean' ? raw : undefined)
const words = (raw: unknown) => (typeof raw === 'string' ? raw : undefined)
const list = (raw: unknown) => (Array.isArray(raw) ? raw.map(String) : undefined)
const whole = (least: number) => (raw: unknown) =>
  typeof raw === 'number' && raw >= least ? Math.floor(raw) : undefined
const oneOf =
  <T>(...known: readonly T[]) =>
  (raw: unknown) =>
    known.find((one) => one === raw)
const OPTION: Shape<SelectOption> = {
  value: scalar,
  group: oneOf('todo', 'doing', 'done'),
  tone: (raw) => (typeof raw === 'boolean' ? undefined : word(raw)),
}
function readOption(raw: unknown): SelectOption[] {
  if (typeof raw === 'string' || typeof raw === 'number') return [{ value: String(raw) }]
  return isPlain(raw) && raw.value !== undefined ? [keptIfAny(readAs(OPTION, raw))] : []
}
const ORDEN_PROPERTY: Shape<OrdenProperty> = {
  options: (raw) => (Array.isArray(raw) ? raw.flatMap(readOption) : undefined),
  format: words,
  one: flag,
}
const ID: Shape<NonNullable<OrdenBase['id']>> = { property: words, prefix: scalar }
const ORDEN_BASE: Shape<OrdenBase> = {
  template: words,
  id: (raw) => (typeof plainAt(raw).property === 'string' ? keptIfAny(readAs(ID, raw)) : undefined),
  properties: (raw) => mapped(plainAt(raw), (one) => readAs(ORDEN_PROPERTY, one)),
  locked: flag,
}
const PROPERTY: Shape<PropertyConfig> = { displayName: (raw) => (raw == null ? undefined : scalar(raw)) }
const ORDEN_VIEW: Shape<OrdenView> = {
  rows: oneOf('notes', 'tasks', 'both'),
  subGroupBy: readSort,
  order: (raw) => (isPlain(raw) ? mapped(raw, (ids) => list(ids) ?? []) : undefined),
  date: words,
  end: words,
  colour: words,
  showCompleted: flag,
  groupOrder: oneOf('rows', 'value'),
  hidden: list,
  locked: flag,
  lines: whole(1),
  freeze: whole(0),
  template: words,
  required: list,
  cardSize: oneOf('small', 'medium', 'large'),
  groups: list,
  noneFirst: flag,
  hideEmpty: flag,
  colourColumns: flag,
}
const VIEW_KEYS = ['type', 'name', 'filters', 'order', 'sort', 'groupBy', 'limit', 'summaries', 'orden', 'nib']
function readView(raw: unknown, at: number): View {
  const plain = plainAt(raw)
  const view: View = {
    type: words(plain.type) ?? 'table',
    name: scalar(plain.name) || `View ${at + 1}`,
    order: list(plain.order) ?? [],
    sort: Array.isArray(plain.sort) ? plain.sort.map(readSort).filter((one) => one !== undefined) : [],
    summaries: wordsAt(plain.summaries),
    orden: readAs(ORDEN_VIEW, plain.orden ?? plain.nib),
    options: rest(plain, VIEW_KEYS),
  }
  const filters = readFilter(plain.filters)
  if (filters !== null) view.filters = filters
  else if (plain.filters !== undefined) view.options.filters = plain.filters
  const groupBy = readSort(plain.groupBy)
  if (groupBy) view.groupBy = groupBy
  if (typeof plain.limit === 'number' && plain.limit > 0) view.limit = plain.limit
  else if (plain.limit !== undefined) view.options.limit = plain.limit
  return view
}
const BASE_KEYS = ['filters', 'formulas', 'properties', 'summaries', 'views', 'orden', 'nib']
function documentOf(yaml: string): Document {
  const document = parseDocument(yaml)
  const [error] = document.errors
  if (error) throw new BasesError(error.message, error.pos[0])
  const held = document.contents
  if (held && !isMap(held) && !(isScalar(held) && held.value === null)) throw new BasesError('This is not a base', 0)
  return document
}
export function readBase(yaml: string): Base {
  const plain = plainAt(documentOf(yaml).toJS())
  const base: Base = {
    formulas: wordsAt(plain.formulas),
    properties: mapped(plainAt(plain.properties), (one) => readAs(PROPERTY, one)),
    summaries: wordsAt(plain.summaries),
    views: Array.isArray(plain.views) ? plain.views.map(readView) : [],
    orden: readAs(ORDEN_BASE, plain.orden ?? plain.nib),
    kept: rest(plain, BASE_KEYS),
  }
  const filters = readFilter(plain.filters)
  if (filters !== null) base.filters = filters
  else if (plain.filters !== undefined) base.kept.filters = plain.filters
  return base
}
const viewPlain = (view: View): Plain => ({
  ...present([
    ['type', view.type],
    ['name', view.name],
    ['filters', view.filters ?? view.options.filters],
    ['order', view.order],
    ['sort', view.sort],
    ['groupBy', view.groupBy],
    ['limit', view.limit ?? view.options.limit],
    ['summaries', view.summaries],
  ]),
  ...rest(view.options, ['filters', 'limit']),
  ...present([['orden', writtenAs(ORDEN_VIEW, view.orden)]]),
})
const ordenBasePlain = (orden: OrdenBase): Plain =>
  writtenAs(ORDEN_BASE, orden, {
    id: orden.id && writtenAs(ID, orden.id),
    properties: mapped(orden.properties, (one) =>
      writtenAs(ORDEN_PROPERTY, one, { options: one.options?.map((option) => writtenAs(OPTION, option)) }),
    ),
  })
const basePlain = (base: Base): Plain => ({
  ...present([
    ['filters', base.filters ?? base.kept.filters],
    ['formulas', base.formulas],
    ['properties', mapped(base.properties, (one) => writtenAs(PROPERTY, one))],
    ['summaries', base.summaries],
    ['views', base.views.map(viewPlain)],
  ]),
  ...rest(base.kept, ['filters']),
  ...present([['orden', ordenBasePlain(base.orden)]]),
})
const keyText = (key: unknown): string => (isScalar(key) ? String(key.value) : String(key))
function renamed(node: YAMLMap): void {
  if (node.items.some((item) => keyText(item.key) === 'orden')) return
  const old = node.items.find((item) => keyText(item.key) === 'nib')
  if (!old) return
  if (isScalar(old.key)) old.key.value = 'orden'
  else old.key = 'orden'
}
const itemName = (item: unknown): string => {
  const name = isPlain(item) ? (item.name ?? item.property ?? item.value ?? item) : item
  return isPlain(name) ? JSON.stringify(name) : String(name)
}
function commentToFirst(node: unknown): void {
  if (!isCollection(node) || node.flow || node.commentBefore == null) return
  const [first] = node.items
  const owner = isPair(first) ? first.key : first
  if (!isNode(owner)) return
  owner.commentBefore = [node.commentBefore, owner.commentBefore].filter((one) => one != null).join('\n')
  node.commentBefore = null
}
const same = (was: unknown, now: unknown): boolean => JSON.stringify(was) === JSON.stringify(now)
function emptied(was: unknown): unknown {
  if (Array.isArray(was)) return []
  return isPlain(was) && was.property === undefined ? {} : undefined
}
function changed(document: Document, node: unknown, was: unknown, now: unknown): unknown {
  if (same(was, now)) return node
  if (isPlain(now) && isMap(node)) {
    const read = isPlain(was) ? was : {}
    for (const key of new Set([...Object.keys(read), ...Object.keys(now)])) {
      const [before, after] = [held(read, key), held(now, key)]
      if (same(before, after)) continue
      const pair = node.items.find((item) => keyText(item.key) === key)
      commentToFirst(pair?.value)
      if (pair) pair.value = changed(document, pair.value, before, after ?? emptied(before))
      else if (after !== undefined) node.items.push(document.createPair(key, after))
      if (after === undefined && !(isCollection(pair?.value) && pair.value.items.length))
        node.items = node.items.filter((one) => one !== pair)
    }
    return node
  }
  if (Array.isArray(now) && isSeq(node)) {
    const read: unknown[] = Array.isArray(was) ? was : []
    const unread = [...node.items]
    const whole = unread.length === read.length
    const left = read.map((one) => {
      const name = itemName(one)
      const at = whole ? 0 : unread.findIndex((item) => itemName(isNode(item) ? item.toJS(document) : item) === name)
      return { was: one, name, node: at === -1 ? undefined : unread.splice(at, 1)[0] }
    })
    const named = now.map((one: unknown) => {
      const at = left.findIndex(({ name }) => name === itemName(one))
      return at === -1 ? undefined : left.splice(at, 1)[0]
    })
    const items = now.map((one: unknown, at) => {
      const from = named[at] ?? left.shift()
      return changed(document, from?.node, from?.was, one)
    })
    node.items = [...items, ...unread]
    return node
  }
  if (isScalar(node) && !isPlain(now) && !Array.isArray(now)) {
    node.value = now
    return node
  }
  return document.createNode(now)
}
function spelledOut(document: Document): void {
  visit(document, {
    Alias(_key, alias) {
      const node = document.createNode(alias.toJS(document), { aliasDuplicateObjects: false }) as Node
      node.comment = alias.comment ?? null
      node.commentBefore = alias.commentBefore ?? null
      return node
    },
  })
  const views = document.get('views')
  for (const one of [document.contents, ...(isSeq(views) ? views.items : [])]) if (isMap(one)) renamed(one)
  if (!isSeq(views)) return
  for (const [at, one] of views.items.entries())
    if (isMap(one) && (one.get('name') ?? '') === '') one.set('name', readView(one.toJS(document), at).name)
}
const OUTPUT = { lineWidth: 0, singleQuote: true } as const
export function writeBase(base: Base, before = ''): string {
  const now = basePlain(base)
  const document = documentOf(before)
  if (isMap(document.contents)) {
    const was = basePlain(readBase(before))
    if (same(was, now)) return before
    spelledOut(document)
    changed(document, document.contents, was, now)
  } else document.contents = document.createNode(now, { aliasDuplicateObjects: false })
  return document.toString(OUTPUT)
}
export function withKept(base: Base, key: string, value: object): Base {
  const kept: Plain = { ...base.orden.kept, [key]: value }
  if (!Object.keys(value).length) Reflect.deleteProperty(kept, key)
  return { ...base, orden: { ...base.orden, kept } }
}
