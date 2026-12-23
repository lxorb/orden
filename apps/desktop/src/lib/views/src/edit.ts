import { followed } from '../../ui-kit/src/api'
import { bare, columnsOf, formatOf, optionsAt } from './columns'
import {
  type Base,
  blankView,
  type Filter,
  held,
  type OrdenBase,
  type OrdenProperty,
  type OrdenView,
  renamedFormula,
  renamedLiteral,
  type Row,
  type SelectOption,
  type Sort,
  type View,
} from '@orden/bases'

export type Changes<T> = { [K in keyof T]?: T[K] | undefined }
function having<T extends object>(was: T, change: Changes<T>): T {
  const next = { ...was }
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) Reflect.deleteProperty(next, key)
    else Reflect.set(next, key, value)
  }
  return next
}
const withView = (base: Base, at: number, change: (view: View) => View): Base => ({
  ...base,
  views: base.views.map((view, index) => (index === at ? change(view) : view)),
})
const withOrden = (view: View, change: Changes<OrdenView>): View => ({ ...view, orden: having(view.orden, change) })
export const setLayout = (base: Base, at: number, type: string): Base =>
  withView(base, at, (view) => ({ ...view, type }))
export const setSort = (base: Base, at: number, change: (sort: Sort[]) => Sort[]): Base =>
  withView(base, at, (view) => ({ ...view, sort: change(view.sort) }))
export const setGroup = (base: Base, at: number, groupBy: Sort | undefined): Base =>
  withView(base, at, (view) => having(view, { groupBy }))
export const setFilter = (base: Base, at: number, filters: Filter | undefined): Base =>
  withView(base, at, (view) => having(view, { filters, options: having(view.options, { filters: undefined }) }))
export function edited<T>(now: readonly T[], shown: readonly T[], at: number, next: T | null): T[] {
  const said = (list: readonly T[]) => list.map((one) => JSON.stringify(one))
  const place = followed(said(shown), at)(said(now))
  return now.flatMap((one, index) => (index !== place ? [one] : next === null ? [] : [next]))
}
export function placed<T>(list: readonly T[], moving: T, target: T, after: boolean): T[] {
  const rest = list.filter((one) => one !== moving)
  const index = rest.indexOf(target)
  if (index === -1 || rest.length === list.length) return [...list]
  rest.splice(after ? index + 1 : index, 0, moving)
  return rest
}
export const setColumns = (
  base: Base,
  at: number,
  rows: readonly Row[],
  change: (columns: string[]) => string[],
): Base => withView(base, at, (view) => ({ ...view, order: change(columnsOf(base, at, rows)) }))
export const showColumn = (base: Base, at: number, rows: readonly Row[], column: string): Base =>
  setColumns(base, at, rows, (now) => [...new Set([...now, column])])
export const hideColumn = (base: Base, at: number, rows: readonly Row[], column: string): Base =>
  setColumns(base, at, rows, (now) => now.filter((one) => one !== column))
type Said = (words: string) => string
function calledIn(value: unknown, said: Said): unknown {
  if (typeof value === 'string') return said(value)
  if (Array.isArray(value)) return value.map((one) => calledIn(one, said))
  if (value === null || typeof value !== 'object') return value
  const all = Object.entries(value)
  const moved = all.flatMap(([key]) => (said(key) === key ? [] : [said(key)]))
  const kept = all.filter(([key]) => said(key) !== key || !moved.includes(key))
  return Object.fromEntries(kept.map(([key, one]) => [said(key), calledIn(one, said)]))
}
export const renameColumns = (base: Base, said: Said): Base => ({
  ...base,
  properties: calledIn(base.properties, said) as Base['properties'],
  views: base.views.map((view) => {
    const { order, hidden, groups, template } = view.orden
    return { ...withOrden(calledIn(view, said) as View, { order, hidden, groups, template }), name: view.name }
  }),
})
function expressed(filter: Filter, change: (source: string) => string): Filter {
  const each = (list: Filter[]) => list.map((one) => expressed(one, change))
  if (typeof filter === 'string') return change(filter)
  if ('and' in filter) return { and: each(filter.and) }
  return 'or' in filter ? { or: each(filter.or) } : { not: each(filter.not) }
}
const withFilters = <T extends { filters?: Filter }>(of: T, change: (source: string) => string): T =>
  of.filters === undefined ? of : { ...of, filters: expressed(of.filters, change) }
export const setSummary = (base: Base, at: number, property: string, name: string | null): Base =>
  withView(base, at, (view) => ({ ...view, summaries: having(view.summaries, { [property]: name ?? undefined }) }))
export const clearSummaries = (base: Base, at: number): Base =>
  withView(base, at, (view) => ({ ...view, summaries: {} }))
export const setHidden = (base: Base, at: number, group: string, hidden: boolean): Base =>
  withView(base, at, (view) => {
    const was = view.orden.hidden ?? []
    const next = hidden ? [...new Set([...was, group])] : was.filter((one) => one !== group)
    return withOrden(view, { hidden: next.length ? next : undefined })
  })
export const setManualOrder = (base: Base, at: number, group: string, ids: string[]): Base =>
  withView(base, at, (view) => {
    const order = {
      ...view.orden.order,
      [group]: mergedOrder(held(view.orden.order, group) ?? [], ids),
    }
    return withOrden(view, { order })
  })
export function mergedOrder(stored: readonly string[], shown: readonly string[]): string[] {
  const shownSet = new Set(shown)
  const storedSet = new Set(stored)
  const places = stored.filter((id) => shownSet.has(id)).length
  if (places === 0) return [...stored, ...shown]
  const runs: string[][] = []
  let run: string[] = []
  let held = false
  for (const id of shown) {
    if (storedSet.has(id)) {
      if (held) {
        runs.push(run)
        run = []
      }
      held = true
    }
    run.push(id)
  }
  runs.push(run)
  let next = 0
  return stored.flatMap((id) => (shownSet.has(id) ? (runs[next++] ?? []) : [id]))
}
export const setOrdenOption = (base: Base, at: number, key: string, value: unknown): Base =>
  withView(base, at, (view) =>
    key === 'date' || key === 'end'
      ? withOrden(view, { [key]: typeof value === 'string' ? value : undefined })
      : withOrden(view, { kept: having(view.orden.kept, { [key]: value }) }),
  )
function freeName(taken: readonly string[], wanted: string): string {
  if (!taken.includes(wanted)) return wanted
  for (let count = 2; ; count++) if (!taken.includes(`${wanted} ${count}`)) return `${wanted} ${count}`
}
export const freeViewName = (base: Base, wanted: string): string =>
  freeName(
    base.views.map((view) => view.name),
    wanted,
  )
export function addView(base: Base, at: number, type?: string): Base {
  const from = base.views[at]
  const name = freeViewName(base, from?.name.trim() ? from.name : 'View')
  const made = from ? { ...from, name, ...(type ? { type } : {}) } : blankView(type, name)
  return { ...base, views: [...base.views.slice(0, at + 1), made, ...base.views.slice(at + 1)] }
}
export function renameView(base: Base, at: number, name: string): Base {
  const trimmed = name.trim()
  if (!trimmed || base.views[at]?.name === trimmed) return base
  return withView(base, at, (view) => ({ ...view, name: freeViewName(base, trimmed) }))
}
export function removeView(base: Base, at: number): Base {
  if (base.views.length < 2 || !base.views[at]) return base
  return { ...base, views: base.views.filter((_, index) => index !== at) }
}
export const setColumnSize = (base: Base, at: number, column: string, width: number): Base =>
  withView(base, at, (view) => {
    const was = view.options.columnSize
    const sizes = was && typeof was === 'object' && !Array.isArray(was) ? was : {}
    return { ...view, options: { ...view.options, columnSize: { ...sizes, [column]: width } } }
  })
export const setViewOrden = <K extends Exclude<keyof OrdenView, 'kept'>>(
  base: Base,
  at: number,
  key: K,
  value: OrdenView[K] | undefined,
): Base => withView(base, at, (view) => withOrden(view, { [key]: value }))
export const setBaseOrden = <K extends 'template' | 'id' | 'locked'>(
  base: Base,
  key: K,
  value: OrdenBase[K] | undefined,
): Base => ({ ...base, orden: having(base.orden, { [key]: value }) })
export const setFormula = (base: Base, name: string, source: string | null): Base => ({
  ...base,
  formulas: having(base.formulas, { [name]: source ?? undefined }),
})
export interface Named {
  base: Base
  name: string
}
export function putFormula(
  base: Base,
  at: number,
  rows: readonly Row[],
  known: string | undefined,
  wanted: string,
  source: string,
): Named {
  if (known !== undefined && held(base.formulas, known) !== undefined)
    return { base: setFormula(base, known, source), name: known }
  const name = freeFormulaName(base, known ?? wanted)
  return { base: showColumn(setFormula(base, name, source), at, rows, `formula.${name}`), name }
}
export function renameFormula(base: Base, from: string, wanted: string): Named {
  if (held(base.formulas, from) === undefined) return { base, name: from }
  const to = freeFormulaName(setFormula(base, from, null), wanted)
  const [was, now] = [`formula.${from}`, `formula.${to}`]
  const said = (source: string) => renamedFormula(source, from, to)
  const names = new Set(Object.keys(base.formulas).map((name) => `formula.${name}`))
  const next = renameColumns(withFilters(base, said), (column) =>
    column === was ? now : names.has(column) ? column : said(column),
  )
  const views = base.views.map((view, at) => {
    const { colour } = view.orden
    const { filters } = withFilters(view, said)
    return withOrden(having(next.views[at] ?? view, { filters }), { colour: colour && said(colour) })
  })
  const formulas = Object.entries(base.formulas).map(([name, source]) => [name === from ? to : name, said(source)])
  const named = { ...next, views, formulas: Object.fromEntries(formulas) as Record<string, string> }
  const format = formatOf(base, was)
  const kept = format === undefined || formatOf(base, now) !== undefined
  return { base: kept ? named : setProperty(named, to, { format }), name: to }
}
export function setProperty(base: Base, key: string, change: Changes<OrdenProperty>): Base {
  const next = having(held(base.orden.properties, key) ?? { kept: {} }, change)
  const empty = Object.keys(next).length === 1 && !Object.keys(next.kept).length
  const properties = having(base.orden.properties, { [key]: empty ? undefined : next })
  return { ...base, orden: { ...base.orden, properties } }
}
export function setOptions(base: Base, property: string, change: (options: SelectOption[]) => SelectOption[]): Base {
  const options = change(optionsAt(base, property))
  return setProperty(base, bare(property), { options: options.length ? options : undefined })
}
export const setOption = (base: Base, property: string, value: string, change: Changes<SelectOption>): Base =>
  setOptions(base, property, (now) => now.map((one) => (one.value === value ? having(one, change) : one)))
export const removeOption = (base: Base, property: string, value: string): Base =>
  setOptions(base, property, (now) => now.filter((one) => one.value !== value))
export const addOption = (base: Base, property: string, value: string): Base =>
  setOptions(base, property, (now) =>
    now.some((one) => one.value === value) ? now : [...now, { value, tone: String((now.length % 6) + 1) }],
  )
const freeFormulaName = (base: Base, wanted: string): string =>
  freeName(Object.keys(base.formulas), wanted.trim() || 'Formula')
export function setDisplayName(base: Base, column: string, words: string): Base {
  const key = bare(column)
  const was = held(base.properties, key) ?? held(base.properties, column) ?? { kept: {} }
  const next = having(was, { displayName: words.trim() || undefined })
  const empty = next.displayName === undefined && !Object.keys(next.kept).length
  const properties = having(base.properties, { [column]: undefined, [key]: empty ? undefined : next })
  return { ...base, properties }
}
export function renamedGroup(base: Base, property: string, from: string, to: string, merge = false): Base {
  if (from === to) return base
  const name = bare(property)
  const swap = (list: readonly string[]) => [...new Set(list.map((one) => (one === from ? to : one)))]
  const literal = (source: string) => renamedLiteral(source, name, from, to)
  const views = base.views.map((view): View => {
    const filtered = withFilters(view, literal)
    if (!groupsBy(view, name)) return filtered
    const { order, hidden, groups } = view.orden
    const carried = held(order, from)
    return withOrden(filtered, {
      order:
        order && carried
          ? having(order, { [from]: undefined, [to]: [...new Set([...(held(order, to) ?? []), ...carried])] })
          : order,
      hidden: merge ? hidden?.filter((one) => one !== from) : hidden && swap(hidden),
      groups: groups && swap(groups),
    })
  })
  return withFilters({ ...base, views }, literal)
}
const groupsBy = (view: View, name: string): boolean =>
  [view.groupBy, view.orden.subGroupBy].some((one) => one !== undefined && bare(one.property) === name)
export function forgottenGroup(base: Base, property: string, value: string): Base {
  const kept = (list: string[] | undefined) => list?.filter((one) => one !== value)
  const views = base.views.map((view): View => {
    if (!groupsBy(view, bare(property))) return view
    const { order, hidden, groups } = view.orden
    return withOrden(view, {
      order: order && having(order, { [value]: undefined }),
      hidden: kept(hidden),
      groups: kept(groups),
    })
  })
  return { ...base, views }
}
export function placeColumn(
  base: Base,
  at: number,
  names: readonly string[],
  moving: string,
  target: string,
  after: boolean,
): Base {
  return moving === target ? base : setViewOrden(base, at, 'groups', placed(names, moving, target, after))
}
export const prunedOrder = (base: Base, at: number, group: string, alive: (id: string) => boolean) =>
  withView(base, at, (view) => {
    const was = held(view.orden.order, group)
    const kept = was?.filter(alive)
    if (!was || !kept || kept.length === was.length) return view
    const order = having(view.orden.order ?? {}, { [group]: kept.length ? kept : undefined })
    return withOrden(view, { order: Object.keys(order).length ? order : undefined })
  })
