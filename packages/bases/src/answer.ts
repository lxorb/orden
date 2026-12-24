import { shownName } from '@orden/markdown/note-name'
import { sought } from '@orden/markdown/words'
import { BasesError } from './errors'
import { compile, type Expression, scopeFor } from './expr/compile'
import { refusing, underGuard } from './expr/pattern'
import { fieldOf, settled, sortCompare, text, type Val } from './expr/runtime'
import { compileFilters } from './filter'
import { bare, held } from './plain'
import { summarize } from './summaries'
import type { Answer, Base, Context, Group, Row, Sort, Value, View } from './types'

const PLAIN_NAME = /^[A-Za-z_$][\w$]*$/
const orNull =
  (run: Expression): Expression =>
  (scope) => {
    try {
      return run(scope)
    } catch {
      return null
    }
  }
function getter(base: Base, property: string): Expression {
  const formula = property.startsWith('formula.') ? property.slice(8) : ''
  if (held(base.formulas, formula) !== undefined)
    return orNull((scope) => scope.row && scope.formula(formula, scope.row))
  const name = bare(property)
  const own: Expression = ({ row }) => row && fieldOf(row.note, name)
  try {
    const run = orNull(compile(property))
    if (/^(file|formula|task|this)\./.test(property) || PLAIN_NAME.test(name)) return run
    return (scope) => (scope.row && Object.hasOwn(scope.row.note, name) ? own : run)(scope)
  } catch (error) {
    if (!(error instanceof BasesError)) throw error
    return own
  }
}
export function viewOf(base: Base, view: string | number | undefined): View | undefined {
  if (typeof view === 'number') return base.views[view]
  return base.views.find((one) => one.name === view) ?? base.views[0]
}
export const groupName = (key: Value): string => text(key)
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
export const blankView = (type = 'table', name = ''): View => ({
  type,
  name,
  order: [],
  sort: [],
  summaries: {},
  orden: { kept: {} },
  options: {},
})
interface Member {
  row: Row
  sort: Val[]
  group: Val
  sub: Val
  words?: string
}
interface Split {
  key: Value
  members: Member[]
}
const KEYED = ['today', 'me', 'zone'] as const
export function compileView(base: Base, which?: string | number): (rows: readonly Row[], context: Context) => Answer {
  const view = viewOf(base, which) ?? blankView()
  const { groupBy, orden, limit = 0 } = view
  const { subGroupBy } = orden
  const passes = compileFilters(base.filters, view.filters)
  const sorts = view.sort.map(({ property, direction }) => ({
    read: getter(base, property),
    descending: direction === 'DESC',
  }))
  const groupOf = groupBy ? getter(base, groupBy.property) : () => null
  const subOf = subGroupBy ? getter(base, subGroupBy.property) : () => null
  const shown = view.order.map((column) => getter(base, column))
  const totals = Object.entries(view.summaries).map(([property, name]) => ({
    property,
    name,
    read: getter(base, property),
  }))
  const kinds = orden.rows ?? 'notes'
  const fanOut = view.type === 'kanban' || view.type === 'board' || groupBy?.property === 'task.tags'
  const optionsOf = ({ property }: Sort) =>
    held(base.orden.properties, bare(property))?.options?.map((option) => option.value) ?? []
  let ofRowAlone = new WeakMap<Row, Member | null>()
  let keptFor = ''

  return (rows, context) => {
    const key = KEYED.map((name) => context[name] ?? '').join('\n')
    if (key !== keptFor) ofRowAlone = new WeakMap()
    keptFor = key
    let beyondRow = 0
    const watched = new Proxy(context, {
      get(target, name): unknown {
        if (!KEYED.some((one) => one === name)) beyondRow++
        return Reflect.get(target, name)
      },
    })
    const scope = scopeFor(null, watched, base.formulas)
    const onRow = <T>(row: Row, read: () => T): T => {
      scope.row = row
      const before = beyondRow
      const { value, partial } = refusing(read)
      if (beyondRow > before || partial) ofRowAlone.delete(row)
      return value
    }
    const memberOf = (row: Row): Member | null => {
      const known = ofRowAlone.get(row)
      if (known !== undefined) return known
      return onRow(row, () => {
        const made = passes(scope)
          ? { row, sort: sorts.map(({ read }) => read(scope)), group: groupOf(scope), sub: subOf(scope) }
          : null
        ofRowAlone.set(row, made)
        return made
      })
    }
    const wordsOf = (member: Member): string =>
      (member.words ??= onRow(member.row, () =>
        sought(
          [member.row.file.basename, member.row.task?.text ?? '', ...shown.map((read) => text(read(scope)))].join('\n'),
        ),
      ))

    const words = sought(context.search ?? '')
      .split(/\s+/)
      .filter(Boolean)
    const spaces = new Map<string, Row>()
    const kept: Member[] = []
    for (const row of rows) {
      if (kinds !== 'both' && kinds !== `${row.kind}s`) continue
      if (!spaces.has(row.root)) spaces.set(row.root, row)
      if (!orden.showCompleted && (row.task?.done || row.task?.cancelled)) continue
      const member = memberOf(row)
      if (member && words.every((word) => wordsOf(member).includes(word))) kept.push(member)
    }
    kept.sort((a, b) => {
      for (const [at, { descending }] of sorts.entries()) {
        const [one = null, other = null] = [a.sort[at], b.sort[at]]
        const order = sortCompare(one, other, context.zone)
        if (order) return descending && one !== null && other !== null ? -order : order
      }
      return 0
    })
    const spaceKeys = new Map<string, string>()
    if (spaces.size > 1)
      for (const [root, row] of spaces) spaceKeys.set(root, spaceKey(row.file.space, [...spaceKeys.values()]))

    const inOrder = <T extends { key: Value }>(keys: T[], by: Sort): T[] => {
      if (orden.groupOrder === 'rows') return keys
      const placed = [...(orden.groups ?? []), ...optionsOf(by)]
      const rank = (key: Value) => {
        const at = placed.indexOf(groupName(key))
        return at === -1 ? placed.length : at
      }
      return keys.sort(({ key: a }, { key: b }) => {
        if (a === null || b === null) return a === b ? 0 : (a === null) === (orden.noneFirst === true) ? -1 : 1
        const paths = by.property === 'file.path' && typeof a === 'string' && typeof b === 'string'
        const order = paths ? byNoteName(a, b) : sortCompare(a, b, context.zone)
        return rank(a) - rank(b) || (by.direction === 'DESC' ? -order : order)
      })
    }
    const split = (members: Member[], fact: 'group' | 'sub', by: Sort | undefined): Split[] => {
      if (!by) return [{ key: null, members }]
      const splits = new Map<string, Split>(optionsOf(by).map((key) => [key, { key, members: [] }]))
      for (const member of members) {
        const said = settled(member[fact])
        const key =
          by.property === 'file.path' && typeof said === 'string' ? (spaceKeys.get(member.row.root) ?? '') + said : said
        const each = fanOut && Array.isArray(key) ? key.filter((one) => groupName(one) !== '') : [key]
        for (const one of each.length ? each : [null]) {
          const into = splits.get(groupName(one)) ?? { key: one, members: [] }
          splits.set(groupName(one), into)
          if (into.members.at(-1) !== member) into.members.push(member)
        }
      }
      return inOrder([...splits.values()], by)
    }
    const summaries = (members: readonly Member[]): Record<string, Value> =>
      Object.fromEntries(
        totals.map(({ property, name, read }) => {
          const values = members.map(({ row }) => {
            scope.row = row
            return settled(read(scope))
          })
          return [property, summarize(name, values, base.summaries, context)]
        }),
      )
    const byHand = (members: Member[], name: string): Member[] => {
      const manual = held(orden.order, name)
      if (!manual?.length) return members
      const place = new Map(manual.map((id, at) => [id, at]))
      const rank = ({ row }: Member) => place.get(orderId(row)) ?? place.get(rowId(row)) ?? manual.length
      return [...members].sort((a, b) => rank(a) - rank(b))
    }
    const grouped = ({ key, members }: Split): Group => ({
      key,
      rows: members.map(({ row }) => row),
      summaries: summaries(members),
    })
    const groups = split(kept, 'group', groupBy).map(({ key, members: all }) => {
      const ordered = byHand(all, groupName(key))
      const members = limit > 0 ? ordered.slice(0, limit) : ordered
      const sub = groupBy && subGroupBy && split(members, 'sub', subGroupBy).map(grouped)
      return { ...grouped({ key, members }), ...(sub && { sub }) }
    })
    const lanes = new Map<string, { key: Value }>()
    for (const { key } of groups.flatMap(({ sub }) => sub ?? []))
      if (!lanes.has(groupName(key))) lanes.set(groupName(key), { key })
    const onScreen = new Set(groups.flatMap((group) => group.rows))
    const limited = kept.filter(({ row }) => onScreen.has(row))
    return {
      groups,
      ...(subGroupBy && { lanes: inOrder([...lanes.values()], subGroupBy).map(({ key }) => key) }),
      total: limited.length,
      summaries: summaries(limited),
    }
  }
}
export const rowId = (row: Row): string => (row.anchor ? `${row.path}#${row.anchor.line}` : row.path)
export const orderId = (row: Row): string => (row.anchor ? `${row.path}#^${row.anchor.hash}` : row.path)
const compiledViews = new WeakMap<Base, Map<string | number, ReturnType<typeof compileView>>>()
function compiled(base: Base, which: string | number): ReturnType<typeof compileView> {
  const views = compiledViews.get(base) ?? new Map<string | number, ReturnType<typeof compileView>>()
  compiledViews.set(base, views)
  const view = views.get(which) ?? compileView(base, which)
  views.set(which, view)
  return view
}
export function answer(base: Base, view: string | number = 0, rows: readonly Row[], context: Context): Answer {
  const { value, partial } = refusing(() => underGuard(base.guarded, () => compiled(base, view)(rows, context)))
  return partial ? { ...value, partial } : value
}
export const cellValue = (base: Base, property: string, row: Row, context: Context): Value =>
  underGuard(base.guarded, () => settled(getter(base, property)(scopeFor(row, context, base.formulas))))
