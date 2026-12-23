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
import { held, isPlain, type Plain, present, rest, word, wordsAt } from './plain'
import type {
  Base,
  CardSize,
  OrdenBase,
  OrdenProperty,
  OrdenView,
  PropertyConfig,
  RowKinds,
  SelectOption,
  Sort,
  View,
} from './types'

const scalar = (value: unknown): string => word(value) ?? ''
function readSort(raw: unknown): Sort | null {
  if (typeof raw === 'string') return { property: raw, direction: 'ASC' }
  if (!isPlain(raw) || typeof raw.property !== 'string') return null
  return {
    property: raw.property,
    direction: String(raw.direction).toUpperCase() === 'DESC' ? 'DESC' : 'ASC',
  }
}
const ROW_KINDS: readonly RowKinds[] = ['notes', 'tasks', 'both']
function readOptions(raw: unknown): SelectOption[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.flatMap((one): SelectOption[] => {
    if (typeof one === 'string' || typeof one === 'number') return [{ value: String(one) }]
    if (!isPlain(one) || one.value === undefined) return []
    const option: SelectOption = { value: scalar(one.value) }
    if (one.group === 'todo' || one.group === 'doing' || one.group === 'done') option.group = one.group
    if (typeof one.tone === 'string' || typeof one.tone === 'number') option.tone = String(one.tone)
    const kept = rest(one, ['value', 'group', 'tone'])
    if (Object.keys(kept).length) option.kept = kept
    return [option]
  })
}
const ORDEN_VIEW_KEYS = [
  'rows',
  'subGroupBy',
  'order',
  'date',
  'end',
  'colour',
  'showCompleted',
  'groupOrder',
  'hidden',
  'locked',
  'lines',
  'freeze',
  'template',
  'required',
  'cardSize',
  'groups',
  'noneFirst',
  'hideEmpty',
  'colourColumns',
]
const CARD_SIZES: readonly CardSize[] = ['small', 'medium', 'large']
function readOrdenView(raw: unknown): OrdenView {
  const orden: OrdenView = { kept: {} }
  if (!isPlain(raw)) return orden
  if (ROW_KINDS.includes(raw.rows as RowKinds)) orden.rows = raw.rows as RowKinds
  const sub = readSort(raw.subGroupBy)
  if (sub) orden.subGroupBy = sub
  if (isPlain(raw.order)) {
    orden.order = Object.fromEntries(
      Object.entries(raw.order).map(([key, list]) => [key, Array.isArray(list) ? list.map(String) : []]),
    )
  }
  if (typeof raw.date === 'string') orden.date = raw.date
  if (typeof raw.end === 'string') orden.end = raw.end
  if (typeof raw.colour === 'string') orden.colour = raw.colour
  if (typeof raw.showCompleted === 'boolean') orden.showCompleted = raw.showCompleted
  if (raw.groupOrder === 'rows' || raw.groupOrder === 'value') orden.groupOrder = raw.groupOrder
  if (Array.isArray(raw.hidden)) orden.hidden = raw.hidden.map(String)
  if (typeof raw.locked === 'boolean') orden.locked = raw.locked
  if (typeof raw.lines === 'number' && raw.lines >= 1) orden.lines = Math.floor(raw.lines)
  if (typeof raw.freeze === 'number' && raw.freeze >= 0) orden.freeze = Math.floor(raw.freeze)
  if (typeof raw.template === 'string') orden.template = raw.template
  if (Array.isArray(raw.required)) orden.required = raw.required.map(String)
  if (CARD_SIZES.includes(raw.cardSize as CardSize)) orden.cardSize = raw.cardSize as CardSize
  if (Array.isArray(raw.groups)) orden.groups = raw.groups.map(String)
  if (typeof raw.noneFirst === 'boolean') orden.noneFirst = raw.noneFirst
  if (typeof raw.hideEmpty === 'boolean') orden.hideEmpty = raw.hideEmpty
  if (typeof raw.colourColumns === 'boolean') orden.colourColumns = raw.colourColumns
  orden.kept = rest(raw, ORDEN_VIEW_KEYS)
  return orden
}
const VIEW_KEYS = ['type', 'name', 'filters', 'order', 'sort', 'groupBy', 'limit', 'summaries', 'orden', 'nib']
function readView(raw: unknown, at: number): View {
  const plain = isPlain(raw) ? raw : {}
  const view: View = {
    type: typeof plain.type === 'string' ? plain.type : 'table',
    name: scalar(plain.name) || `View ${at + 1}`,
    order: Array.isArray(plain.order) ? plain.order.map(String) : [],
    sort: Array.isArray(plain.sort) ? plain.sort.map(readSort).filter((one) => one !== null) : [],
    summaries: wordsAt(plain.summaries),
    orden: readOrdenView(plain.orden ?? plain.nib),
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
function readOrdenProperty(raw: unknown): OrdenProperty {
  const plain = isPlain(raw) ? raw : {}
  const property: OrdenProperty = { kept: rest(plain, ['options', 'format', 'one']) }
  const options = readOptions(plain.options)
  if (options) property.options = options
  if (typeof plain.format === 'string') property.format = plain.format
  if (typeof plain.one === 'boolean') property.one = plain.one
  return property
}
function readOrdenBase(raw: unknown): OrdenBase {
  const plain = isPlain(raw) ? raw : {}
  const orden: OrdenBase = {
    properties: isPlain(plain.properties)
      ? Object.fromEntries(Object.entries(plain.properties).map(([key, one]) => [key, readOrdenProperty(one)]))
      : {},
    kept: rest(plain, ['template', 'id', 'properties', 'locked']),
  }
  if (typeof plain.template === 'string') orden.template = plain.template
  if (isPlain(plain.id) && typeof plain.id.property === 'string') {
    orden.id = {
      property: plain.id.property,
      prefix: scalar(plain.id.prefix),
    }
    const kept = rest(plain.id, ['property', 'prefix'])
    if (Object.keys(kept).length) orden.id.kept = kept
  }
  if (typeof plain.locked === 'boolean') orden.locked = plain.locked
  return orden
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
  const read: unknown = documentOf(yaml).toJS()
  const plain = isPlain(read) ? read : {}
  const base: Base = {
    formulas: wordsAt(plain.formulas),
    properties: isPlain(plain.properties)
      ? Object.fromEntries(
          Object.entries(plain.properties).map(([key, one]): [string, PropertyConfig] => {
            const config = isPlain(one) ? one : {}
            const property: PropertyConfig = { kept: rest(config, ['displayName']) }
            if (config.displayName != null) property.displayName = scalar(config.displayName)
            return [key, property]
          }),
        )
      : {},
    summaries: wordsAt(plain.summaries),
    views: Array.isArray(plain.views) ? plain.views.map(readView) : [],
    orden: readOrdenBase(plain.orden ?? plain.nib),
    kept: rest(plain, BASE_KEYS),
  }
  const filters = readFilter(plain.filters)
  if (filters !== null) base.filters = filters
  else if (plain.filters !== undefined) base.kept.filters = plain.filters
  return base
}
const sortPlain = (sort: Sort): Plain => ({ property: sort.property, direction: sort.direction })
const ordenViewPlain = (orden: OrdenView): Plain =>
  present([
    ['rows', orden.rows],
    ['subGroupBy', orden.subGroupBy && sortPlain(orden.subGroupBy)],
    ['order', orden.order],
    ['date', orden.date],
    ['end', orden.end],
    ['colour', orden.colour],
    ['showCompleted', orden.showCompleted],
    ['groupOrder', orden.groupOrder],
    ['hidden', orden.hidden],
    ['locked', orden.locked],
    ['lines', orden.lines],
    ['freeze', orden.freeze],
    ['template', orden.template],
    ['required', orden.required],
    ['cardSize', orden.cardSize],
    ['groups', orden.groups],
    ['noneFirst', orden.noneFirst],
    ['hideEmpty', orden.hideEmpty],
    ['colourColumns', orden.colourColumns],
    ...Object.entries(orden.kept),
  ])
const viewPlain = (view: View): Plain =>
  present([
    ['type', view.type],
    ['name', view.name],
    ['filters', view.filters ?? view.options.filters],
    ['order', view.order],
    ['sort', view.sort.map(sortPlain)],
    ['groupBy', view.groupBy && sortPlain(view.groupBy)],
    ['limit', view.limit ?? view.options.limit],
    ['summaries', view.summaries],
    ...Object.entries(rest(view.options, ['filters', 'limit'])),
    ['orden', ordenViewPlain(view.orden)],
  ])
const optionPlain = ({ kept, ...option }: SelectOption): Plain =>
  present([...Object.entries(option), ...Object.entries(kept ?? {})])
const ordenBasePlain = (orden: OrdenBase): Plain =>
  present([
    ['template', orden.template],
    [
      'id',
      orden.id && {
        property: orden.id.property,
        prefix: orden.id.prefix,
        ...orden.id.kept,
      },
    ],
    [
      'properties',
      Object.fromEntries(
        Object.entries(orden.properties).map(([key, one]) => [
          key,
          present([
            ['options', one.options?.map(optionPlain)],
            ['format', one.format],
            ['one', one.one],
            ...Object.entries(one.kept),
          ]),
        ]),
      ),
    ],
    ['locked', orden.locked],
    ...Object.entries(orden.kept),
  ])
const basePlain = (base: Base): Plain =>
  present([
    ['filters', base.filters ?? base.kept.filters],
    ['formulas', base.formulas],
    [
      'properties',
      Object.fromEntries(
        Object.entries(base.properties).map(([key, one]) => [
          key,
          present([['displayName', one.displayName], ...Object.entries(one.kept)]),
        ]),
      ),
    ],
    ['summaries', base.summaries],
    ['views', base.views.map(viewPlain)],
    ...Object.entries(rest(base.kept, ['filters'])),
    ['orden', ordenBasePlain(base.orden)],
  ])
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
  } else document.contents = document.createNode(now)
  return document.toString(OUTPUT)
}
