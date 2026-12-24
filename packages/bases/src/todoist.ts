import { type DateWordOptions, dateWords, weekdayFrom } from './date-words'
import { BasesError } from './errors'
import { escaped } from './plain'
import type { Filter } from './types'

const quote = (text: string) => JSON.stringify(text)
const pattern = (name: string) => (name.includes('*') ? `/^${name.split('*').map(escaped).join('.*')}$/i` : null)
const named = (value: string, name: string): string =>
  name.includes('*') ? `${pattern(name)}.matches(${value})` : `${value}.lower() == ${quote(name.toLowerCase())}`
const MONDAY = weekdayFrom(1, false)
const TERMS = new Map(
  (
    [
      ['today|heute', 'task.date == today()'],
      ['tomorrow|morgen', 'task.date == today() + "1d"'],
      ['yesterday|gestern', 'task.date == today() - "1d"'],
      ['overdue|od|überfällig|ueberfaellig', 'task.deadline < today()'],
      ['no date|kein datum|ohne datum', '!task.date'],
      ['no time|keine uhrzeit', 'task.date && !task.time'],
      ['no deadline|keine deadline', '!task.deadline'],
      ['no priority|keine priorität|p4', 'task.priority >= 4'],
      ['p1', 'task.priority == 1'],
      ['p2', 'task.priority == 2'],
      ['p3', 'task.priority == 3'],
      ['no labels|no label|keine labels', 'task.tags.isEmpty()'],
      ['recurring|wiederkehrend', 'task.recurring'],
      ['subtask|subtasks|unteraufgabe', 'task.subtask'],
      ['assigned|zugewiesen', 'task.assignee'],
      ['shared|geteilt', 'file.shared'],
      ['view all|all|alle', 'true'],
      ['uncompletable', 'false'],
      ['next week|nächste woche', `task.date >= ${MONDAY} && task.date < ${MONDAY} + "7d"`],
    ] as const
  ).flatMap(([names, filter]) => names.split('|').map((name) => [name, filter] as const)),
)
const CREATED = 'if(task.created, task.created, file.ctime.date())'
const DATED = new Map([
  ...['date', 'datum', 'due', 'fällig'].map((name) => [name, 'task.date'] as const),
  ['deadline', 'task.deadline'],
  ...['created', 'erstellt'].map((name) => [name, CREATED] as const),
])
const SIDES = new Map([
  ['', '=='],
  ['before', '<'],
  ['vor', '<'],
  ['after', '>'],
  ['nach', '>'],
])
function keyed(key: string, value: string, options: DateWordOptions, at: number): string | null {
  const [name = '', side = '', ...more] = key.split(' ')
  const [field, op] = [DATED.get(name), SIDES.get(side)]
  if (field && op && !more.length) {
    const date = dateWords(value, options)
    if (!date) throw new BasesError(`"${value}" is not a date`, at)
    return `${field === 'task.date' && date.startsWith('now()') ? 'task.at' : field} ${op} ${date}`
  }
  if (key === 'assigned to' || key === 'zugewiesen an') {
    if (/^(me|mich|mir)$/i.test(value)) return 'task.mine'
    return `task.assignee && ${/^(others|andere)$/i.test(value) ? '!task.mine' : named('task.assignee', value)}`
  }
  return key === 'search' || key === 'suche' ? `task.text.lower().contains(${quote(value.toLowerCase())})` : null
}
function term(text: string, options: DateWordOptions, at: number): string {
  const lower = text.toLowerCase()
  const known = TERMS.get(lower)
  if (known) return known
  const days = /^(?:next |nächsten? )?(\d+) (?:days?|tagen?|tage)$/.exec(lower)?.[1]
  if (days) return `task.date >= today() && task.date < today() + "${days}d"`
  const [, key, value = ''] = /^([a-zäö ]+?)\s*:\s*(.*)$/i.exec(text) ?? []
  const asked = key && keyed(key.toLowerCase().replace(/\s+/g, ' '), value.trim(), options, at)
  if (asked) return asked
  const [, mark = '', name = ''] = /^(##|[#@%/])\s*(.*)$/s.exec(text) ?? []
  const wild = pattern(name)
  if (mark === '##')
    return `${wild ? `${wild}.matches(file.folder)` : `file.inFolder(${quote(name)})`} || ${named('file.basename', name)}`
  if (mark === '#' && wild) return named('file.basename', name)
  if (mark === '/') return name === '*' ? 'task.section' : `task.section && ${named('task.section', name)}`
  if (mark) return wild ? `task.tags.filter(${wild}.matches(value)).length > 0` : `task.hasTag(${quote(name)})`
  const date = dateWords(text, options)
  if (date) return `task.date == ${date}`
  throw new BasesError(`"${text}" is not a filter`, at)
}
interface Token {
  kind: 'op' | 'term'
  text: string
  at: number
}
function tokens(source: string): Token[] {
  const out: Token[] = []
  let term = ''
  let termAt = 0
  const flush = () => {
    if (term.trim()) out.push({ kind: 'term', text: term.trim(), at: termAt })
    term = ''
  }
  for (const { 0: said, index: at } of source.matchAll(/\\?[^]/g)) {
    const starts = !term.trim()
    if ('&|(),'.includes(said) || (said === '!' && starts)) {
      flush()
      out.push({ kind: 'op', text: said, at })
      continue
    }
    if (starts) termAt = at
    term += said.slice(-1)
  }
  flush()
  return out
}
function parseList(list: readonly Token[], options: DateWordOptions): Filter {
  let at = 0
  const passed = (op: string) => {
    const is = list[at]?.kind === 'op' && list[at]?.text === op
    if (is) at++
    return is
  }
  const joined = (op: string, inner: () => Filter, join: (members: Filter[]) => Filter): Filter => {
    const first = inner()
    const members = [first]
    while (passed(op)) members.push(inner())
    return members.length === 1 ? first : join(members)
  }
  const or = (): Filter => joined('|', and, (members) => ({ or: members }))
  const and = (): Filter => joined('&', not, (members) => ({ and: members }))
  const not = (): Filter => (passed('!') ? { not: [not()] } : primary())
  const primary = (): Filter => {
    const token = list[at]
    if (!token) throw new BasesError('The filter ends too soon', list.at(-1)?.at ?? 0)
    if (passed('(')) {
      const inner = or()
      if (!passed(')')) throw new BasesError('A "(" is not closed', token.at)
      return inner
    }
    if (token.kind === 'op') throw new BasesError(`Unexpected "${token.text}"`, token.at)
    at++
    return term(token.text, options, token.at)
  }
  const filter = or()
  const left = list[at]
  if (left) throw new BasesError(`Unexpected "${left.text}"`, left.at)
  return filter
}
export function fromTodoist(source: string, options: DateWordOptions = {}): Filter[] {
  const lists: Token[][] = [[]]
  let depth = 0
  for (const token of tokens(source)) {
    if (token.kind === 'op') depth += token.text === '(' ? 1 : token.text === ')' ? -1 : 0
    if (token.kind === 'op' && token.text === ',' && depth === 0) lists.push([])
    else lists.at(-1)?.push(token)
  }
  return lists.filter((list) => list.length).map((list) => parseList(list, options))
}
