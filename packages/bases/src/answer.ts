import { shownName } from '@orden/markdown/note-name'
import { sought } from '@orden/markdown/sought'
import { compile, formulaReader } from './expr/compile'
import { refusing, underGuard } from './expr/pattern'
import { fieldOf, type Scope, settled, sortCompare, text, type Val } from './expr/runtime'
import { compileFilters } from './filter'
import { bare, held } from './plain'
import { summarize } from './summaries'
import type { Answer, Base, Context, Group, Row, Sort, Value, View } from './types'
import { BasesError } from './errors'

interface RowFacts {
  pass: boolean
  sort: Val[]
  group: Val
  sub: Val
  words: string | null
}
interface Getter {
  run: (scope: Scope) => Val
  local: boolean
  clock: boolean
}
const PLAIN_NAME = /^[A-Za-z_$][\w$]*$/
function keyNamed(property: string): string | null {
  const name = bare(property)
  return /^(file|formula|task|this)\./.test(property) || PLAIN_NAME.test(name) ? null : name
}
const orNull =
  (run: Getter['run']): Getter['run'] =>
  (scope) => {
    try {
      return run(scope)
    } catch {
      return null
    }
  }
function getter(base: Base, property: string): Getter {
  const formula = property.startsWith('formula.') ? property.slice(8) : null
  if (formula !== null && held(base.formulas, formula) !== undefined)
    return {
      local: true,
      clock: false,
      run: orNull((scope) => (scope.row ? scope.formula(formula, scope.row) : null)),
    }
  try {
    const compiled = compile(property)
    const key = keyNamed(property)
    const run = orNull(compiled.run)
    return {
      local: compiled.local,
      clock: compiled.clock,
      run: (scope) =>
        key !== null && scope.row && Object.hasOwn(scope.row.note, key) ? fieldOf(scope.row.note, key) : run(scope),
    }
  } catch (error) {
    if (!(error instanceof BasesError)) throw error
    const name = bare(property)
    return {
      local: true,
      clock: false,
      run: (scope) => (scope.row ? fieldOf(scope.row.note, name) : null),
    }
  }
}
const thisIds = new WeakMap<Row, number>()
let thisCount = 0
function thisId(row: Row): number {
  const known = thisIds.get(row)
  if (known !== undefined) return known
  thisCount += 1
  thisIds.set(row, thisCount)
  return thisCount
}
const NONE: Getter = { local: true, clock: false, run: () => null }
export function viewOf(base: Base, view: string | number | undefined): View | undefined {
  if (typeof view === 'number') return base.views[view]
  return base.views.find((one) => one.name === view) ?? base.views[0]
}
export const groupName = (key: Value): string => (key === null ? '' : text(key))
function spaceKey(name: string, taken: readonly string[]): string {
  const key = `${name}//`
  return taken.includes(key) ? spaceKey(key, taken) : key
}
export function placeOfKey(key: string): { space: string | null; path: string } {
  const at = key.lastIndexOf('//')
  return at === -1
    ? { space: null, path: key }
    : { space: key.slice(0, at).replace(/(?:\/\/)+$/, ''), path: key.slice(at + 2) }
}
function byNoteName(a: string, b: string): number {
  const name = (path: string) => shownName(path.slice(path.lastIndexOf('/') + 1))
  return sortCompare(name(a), name(b)) || sortCompare(a, b)
}
const optionOrder = (base: Base, property: string): string[] =>
  held(base.orden.properties, bare(property))?.options?.map((option) => option.value) ?? []
export interface CompiledView {
  view: View
  answer: (rows: readonly Row[], context: Context) => Answer
}
export const blankView = (type = 'table', name = ''): View => ({
  type,
  name,
  order: [],
  sort: [],
  summaries: {},
  orden: { kept: {} },
  options: {},
})
export function compileView(base: Base, which?: string | number): CompiledView {
  const view = viewOf(base, which) ?? blankView()
  const filter = compileFilters(base.filters, view.filters)
  const sorts = view.sort.map((sort) => ({
    get: getter(base, sort.property),
    descending: sort.direction === 'DESC',
  }))
  const group = view.groupBy ? getter(base, view.groupBy.property) : NONE
  const sub = view.orden.subGroupBy ? getter(base, view.orden.subGroupBy.property) : NONE
  const shown = view.order.map((column) => getter(base, column))
  const formulas = Object.values(base.formulas).flatMap((source) => {
    try {
      return [compile(source)]
    } catch {
      return []
    }
  })
  const getters = [group, sub, ...sorts.map((one) => one.get), ...shown]
  const local = filter.local && [...formulas, ...getters].every((one) => one.local)
  const clock = filter.clock || [...formulas, ...getters].some((one) => one.clock)
  const kinds = view.orden.rows ?? 'notes'
  const fanOut = view.type === 'kanban' || view.type === 'board' || view.groupBy?.property === 'task.tags'
  const showCompleted = view.orden.showCompleted ?? false
  let facts = new WeakMap<Row, RowFacts>()
  let factsFor = ''
  const answer = (rows: readonly Row[], context: Context): Answer => {
    const key = [
      context.today,
      clock ? context.now : '',
      context.this ? thisId(context.this) : '',
      context.me ?? '',
      context.zone ?? '',
    ].join('\n')
    if (!local || key !== factsFor) {
      facts = new WeakMap()
      factsFor = key
    }
    const read = formulaReader(base.formulas)
    const scope: Scope = {
      row: null,
      context,
      locals: null,
      formula: (name, row) => read(name, row, scope),
    }
    const words = sought(context.search ?? '')
      .split(/\s+/)
      .filter(Boolean)
    const factsOf = (row: Row): RowFacts => {
      const known = facts.get(row)
      if (known) return known
      scope.row = row
      const pass = filter.test(scope)
      const made: RowFacts = pass
        ? {
            pass,
            sort: sorts.map((one) => one.get.run(scope)),
            group: group.run(scope),
            sub: sub.run(scope),
            words: null,
          }
        : { pass, sort: [], group: null, sub: null, words: null }
      facts.set(row, made)
      return made
    }
    const wordsOf = (row: Row, one: RowFacts): string => {
      if (one.words === null) {
        scope.row = row
        one.words = sought(
          [row.file.basename, row.task?.text ?? '', ...shown.map((get) => text(get.run(scope)))].join('\n'),
        )
      }
      return one.words
    }
    const kept: { row: Row; facts: RowFacts; at: number }[] = []
    const spaces = new Map<string, Row>()
    rows.forEach((row, at) => {
      if (kinds === 'notes' && row.kind !== 'note') return
      if (kinds === 'tasks' && row.kind !== 'task') return
      if (!spaces.has(row.root)) spaces.set(row.root, row)
      if (!showCompleted && row.task && (row.task.done || row.task.cancelled)) return
      const one = factsOf(row)
      if (!one.pass) return
      if (words.length && !words.every((word) => wordsOf(row, one).includes(word))) return
      kept.push({ row, facts: one, at })
    })
    kept.sort((a, b) => {
      for (let index = 0; index < sorts.length; index++) {
        const order = sortCompare(a.facts.sort[index] ?? null, b.facts.sort[index] ?? null, context.zone)
        if (order !== 0) {
          const nullLast = a.facts.sort[index] === null || b.facts.sort[index] === null
          return sorts[index]?.descending && !nullLast ? -order : order
        }
      }
      return a.at - b.at
    })
    const spaceKeys = new Map<string, string>()
    if (spaces.size > 1 && [view.groupBy, view.orden.subGroupBy].some((by) => by?.property === 'file.path'))
      for (const [root, row] of spaces) spaceKeys.set(root, spaceKey(row.file.space, [...spaceKeys.values()]))
    const limit = view.limit && view.limit > 0 ? view.limit : null
    const cut = <T>(members: T[]): T[] => (limit === null ? members : members.slice(0, limit))
    const summaries = (members: readonly { row: Row; facts: RowFacts }[]) => {
      const out: Record<string, Value> = {}
      for (const [property, name] of Object.entries(view.summaries)) {
        const get = getter(base, property)
        const values = members.map((one) => {
          scope.row = one.row
          return settled(get.run(scope))
        })
        out[property] = summarize(name, values, base.summaries, context)
      }
      return out
    }
    const orderKeys = <T extends { key: Value }>(keys: T[], by: Sort): T[] => {
      const options = optionOrder(base, by.property)
      const placed = view.orden.groups ?? []
      const rank = (key: Value): number => {
        const name = groupName(key)
        const own = placed.indexOf(name)
        if (own !== -1) return own
        const option = options.indexOf(name)
        return placed.length + (option === -1 ? options.length : option)
      }
      const noneFirst = view.orden.noneFirst === true
      if (view.orden.groupOrder !== 'rows')
        keys.sort((a, b) => {
          if (a.key === null || b.key === null) return a.key === b.key ? 0 : (a.key === null) !== noneFirst ? 1 : -1
          const byRank = rank(a.key) - rank(b.key)
          if (byRank !== 0) return byRank
          const order =
            by.property === 'file.path' && typeof a.key === 'string' && typeof b.key === 'string'
              ? byNoteName(a.key, b.key)
              : sortCompare(a.key, b.key, context.zone)
          return by.direction === 'DESC' ? -order : order
        })
      return keys
    }
    const lanesOf = (groups: Group[], by: Sort): Value[] => {
      const seen = new Map<string, { key: Value }>()
      for (const group of groups)
        for (const one of group.sub ?? []) {
          const name = groupName(one.key)
          if (!seen.has(name)) seen.set(name, { key: one.key })
        }
      return orderKeys([...seen.values()], by).map((one) => one.key)
    }
    const grouped = (
      members: { row: Row; facts: RowFacts }[],
      keyOf: (one: RowFacts) => Val,
      by: Sort | undefined,
      inner?: (members: { row: Row; facts: RowFacts }[]) => Group[],
      top = false,
    ): Group[] => {
      const cutGroup = (inGroup: { row: Row; facts: RowFacts }[], name: string) =>
        top ? cut(ordered(inGroup, name)) : inGroup
      if (!by) {
        const only = cutGroup(members, '')
        return [{ key: null, rows: only.map((one) => one.row), summaries: summaries(only) }]
      }
      const options = optionOrder(base, by.property)
      const groups = new Map<string, { key: Value; members: { row: Row; facts: RowFacts }[] }>()
      for (const option of options) groups.set(option, { key: option, members: [] })
      const into = (key: Value, one: { row: Row; facts: RowFacts }) => {
        const name = groupName(key)
        const found = groups.get(name)
        if (found) {
          if (found.members.at(-1) !== one) found.members.push(one)
        } else groups.set(name, { key, members: [one] })
      }
      for (const one of members) {
        const said = settled(keyOf(one.facts))
        const key =
          by.property === 'file.path' && typeof said === 'string' ? (spaceKeys.get(one.row.root) ?? '') + said : said
        if (fanOut && Array.isArray(key)) {
          const each = key.filter((member) => member !== null && groupName(member) !== '')
          if (!each.length) into(null, one)
          for (const member of each) into(member, one)
        } else into(key, one)
      }
      const keys = orderKeys([...groups.values()], by)
      return keys.map(({ key, members: inGroup }) => {
        const only = cutGroup(inGroup, groupName(key))
        const out: Group = {
          key,
          rows: only.map((one) => one.row),
          summaries: summaries(only),
        }
        if (inner) out.sub = inner(only)
        return out
      })
    }
    const ordered = <T extends { row: Row }>(members: T[], name: string): T[] => {
      const manual = held(view.orden.order, name)
      if (!manual?.length) return members
      const place = new Map(manual.map((id, at) => [id, at]))
      const rank = (one: T) => place.get(orderId(one.row)) ?? place.get(rowId(one.row)) ?? manual.length
      return [...members].sort((a, b) => rank(a) - rank(b))
    }
    const subBy = view.orden.subGroupBy
    const groups = grouped(
      kept,
      (one) => one.group,
      view.groupBy,
      subBy ? (members) => grouped(members, (one) => one.sub, subBy) : undefined,
      true,
    )
    const laned = subBy ? { lanes: lanesOf(groups, subBy) } : {}
    if (limit === null) return { groups, ...laned, total: kept.length, summaries: summaries(kept) }
    const onScreen = new Set(groups.flatMap((group) => group.rows))
    const limited = kept.filter((one) => onScreen.has(one.row))
    return { groups, ...laned, total: limited.length, summaries: summaries(limited) }
  }
  return { view, answer }
}
export const rowId = (row: Row): string => (row.anchor ? `${row.path}#${row.anchor.line}` : row.path)
export const orderId = (row: Row): string => (row.anchor ? `${row.path}#^${row.anchor.hash}` : row.path)
const compiledViews = new WeakMap<Base, Map<string | number, CompiledView>>()
export function answer(base: Base, view: string | number | undefined, rows: readonly Row[], context: Context): Answer {
  const { value, partial } = refusing(() => underGuard(base.guarded, () => answerOf(base, view, rows, context)))
  return partial ? { ...value, partial } : value
}
function answerOf(base: Base, view: string | number | undefined, rows: readonly Row[], context: Context): Answer {
  const views = compiledViews.get(base) ?? new Map<string | number, CompiledView>()
  compiledViews.set(base, views)
  const key = view ?? 0
  let compiled = views.get(key)
  if (!compiled) {
    compiled = compileView(base, view)
    views.set(key, compiled)
  }
  return compiled.answer(rows, context)
}
export function cellValue(base: Base, property: string, row: Row, context: Context): Value {
  const read = formulaReader(base.formulas)
  const scope: Scope = { row, context, locals: null, formula: (name, at) => read(name, at, scope) }
  return underGuard(base.guarded, () => settled(getter(base, property).run(scope)))
}
