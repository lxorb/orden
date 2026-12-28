import { civil } from '@orden/markdown/days'
import { parseRule, ruleText } from '@orden/bases'
import { leadOf } from '@orden/markdown/lead'
import { taskLine } from '@orden/markdown/task-edits'
import { NO_PRIORITY, type Priority, type Remind, type TaskFields } from '@orden/markdown/task-line'
import { asWords } from '@orden/markdown/words'
import { readCsv } from './csv'
import { dayOf, wallClock } from './meta'
import { given, list, oneLine, type Said, written } from './said'
import { safeName } from './names'
import type { ImportPlan, Planned } from './plan'
import type { Source } from './sources'
import { grouped } from '../../link-index/src/api'
import { asRecord, isRecord, nameOf, parsed, quietly } from '../../platform/src/api'
import { clockTime, linkWords } from './words'

interface Project {
  id: string
  name: string
  parent?: string
  inbox: boolean
  about?: string[]
}
interface Section {
  id: string
  project: string
  name: string
  order: number
  about?: string[]
}
interface Comment {
  text: string
  at?: string
}
interface Task {
  id: string
  project: string
  section?: string
  parent?: string
  text: string
  description: string
  priority: Priority
  due?: string
  time?: string
  zone?: string
  repeats?: string
  deadline?: string
  duration?: number
  labels: string[]
  order: number
  done?: string
  assignee?: string
  remind: Remind[]
  comments: Comment[]
}
export interface Account {
  projects: Project[]
  sections: Section[]
  tasks: Task[]
}
export function tagOf(label: string): string {
  return label
    .trim()
    .replace(/^[@#]/, '')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{M}\p{N}\p{Extended_Pictographic}_/-]/gu, '')
}
export function clockOf(written: string): { time?: string; rest: string } {
  const found = /\s+(?:at|@)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?(?=\s|$)/i.exec(written)
  if (!found) return { rest: written }
  const time = clockTime(found[1] ?? '', found[2], found[3])
  if (time === null) return { rest: written }
  return { time, rest: `${written.slice(0, found.index)}${written.slice(found.index + found[0].length)}` }
}
export function ruleOf(written: string): string | null {
  const said = clockOf(written)
    .rest.trim()
    .toLowerCase()
    .replace(/^every other (day|week|month|year)$/, 'every 2 $1s')
    .replace(/\bevery (?:work ?day|weekday)s?\b/, 'every weekday')
    .replace(/\b(starting|from) .*$/, '')
    .trim()
  const rule = parseRule(said)
  return rule ? ruleText(rule) : null
}
function linesOf(task: Task, children: ReadonlyMap<string, Task[]>, depth: number, kept: Kept): string[] {
  if (kept.written.has(task)) return []
  kept.written.add(task)
  const pad = '  '.repeat(depth)
  const rule = task.repeats ? ruleOf(task.repeats) : null
  if (task.repeats && !rule) kept.words += 1
  const fields: TaskFields = {
    text: asWords(oneLine(task.text)).replace(/(^|\s)@([\p{L}\p{N}_/-]+)/gu, '$1#$2'),
    status: task.done ? 'x' : ' ',
    done: !!task.done,
    cancelled: false,
    remind: task.remind,
    priority: task.priority,
    tags: task.labels.map(tagOf).filter(Boolean),
    dependsOn: [],
    fields: {},
    ...given({
      start: task.due,
      time: task.time ?? (rule && task.repeats ? clockOf(task.repeats).time : undefined),
      zone: task.zone,
      recurrence: rule,
      deadline: task.deadline,
      duration: task.duration,
      assignee: asWords(task.assignee ?? ''),
      completed: task.done,
    }),
  }
  const under = `${pad}  `
  const inside = (text: string) =>
    text.split(/\r?\n/).flatMap((line) => (line.trim() ? [`${under}${inert(line.trimEnd())}`] : []))
  const lines = [taskLine(fields, `${pad}- `), ...inside(task.description)]
  if (task.repeats && !rule) lines.push(`${under}Todoist: ${asWords(task.repeats)}`)
  for (const { at, text } of task.comments) lines.push(...inside(at ? `${at}: ${text}` : text))
  for (const child of children.get(task.id) ?? []) lines.push(...linesOf(child, children, depth + 1, kept))
  return lines
}
function inert(line: string): string {
  const words = wordsOf(line)
  const { marker, item } = leadOf(words, 0)
  return marker ? words.slice(0, item) + words.slice(item).replace(/^\[(?=.\])/, '\\[') : words
}
function wordsOf(line: string): string {
  let out = ''
  let at = 0
  for (const found of line.matchAll(ANGLED_LINK)) {
    out += `${asWords(line.slice(at, found.index))}[${asWords(found[1] ?? '')}](<${found[2]}>)`
    at = found.index + found[0].length
  }
  return out + asWords(line.slice(at))
}
const ANGLED_LINK = /\[((?:\\.|[^\\[\]\n])*)\]\(<([^<>\n]*)>\)/g
function aboutLines(about: readonly string[] = []): string[] {
  const said = about.map((one) => one.replace(/\r\n?/g, '\n').trim()).filter(Boolean)
  return said.length ? said.join('\n\n').split('\n').map(inert) : []
}
interface Kept {
  words: number
  written: Set<Task>
}
const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order
export function planOf(account: Account): ImportPlan {
  const kept: Kept = { words: 0, written: new Set() }
  const projects = new Map(account.projects.map((one) => [one.id, one]))
  const parents = new Set(account.projects.flatMap((one) => (one.parent ? [one.parent] : [])))
  const folderOf = (project: Project, seen = new Set<string>()): string => {
    const parent = project.parent ? projects.get(project.parent) : undefined
    const name = safeName(project.name) || 'Todoist'
    if (!parent || seen.has(parent.id)) return name
    seen.add(project.id)
    return `${folderOf(parent, seen)}/${name}`
  }
  const pathOf = (project: Project): string => {
    const name = safeName(project.name) || 'Todoist'
    if (project.inbox) return name
    const folder = folderOf(project)
    return parents.has(project.id) ? `${folder}/${name}` : folder
  }
  const tasks = [...account.tasks].sort(byOrder)
  const children = grouped(tasks, (one) => (one.parent ? [one.parent] : []))
  const byId = new Map(tasks.map((one) => [one.id, one]))
  const atTop = (task: Task): boolean => {
    if (!task.parent || !byId.has(task.parent)) return true
    const seen = new Set<string>()
    for (let at = byId.get(task.parent); at; at = at.parent ? byId.get(at.parent) : undefined) {
      if (at === task) return true
      if (seen.has(at.id)) return false
      seen.add(at.id)
    }
    return false
  }
  const top = grouped(tasks.filter(atTop), (one) => [projects.has(one.project) ? one.project : ELSEWHERE])
  const all: Project[] = top.has(ELSEWHERE)
    ? [...account.projects, { id: ELSEWHERE, name: 'Todoist', inbox: false }]
    : account.projects
  const files: Planned[] = []
  for (const project of all) {
    const own = top.get(project.id) ?? []
    const sections = account.sections.filter((one) => one.project === project.id).sort(byOrder)
    const lines: string[] = aboutLines(project.about)
    if (lines.length) lines.push('')
    if (lines[0]?.startsWith('---')) lines.unshift('')
    for (const task of own.filter((one) => !one.section || !sections.some((section) => section.id === one.section))) {
      lines.push(...linesOf(task, children, 0, kept))
    }
    for (const section of sections) {
      if (lines.length && lines.at(-1) !== '') lines.push('')
      lines.push(`## ${asWords(oneLine(section.name))}`, '')
      const about = aboutLines(section.about)
      if (about.length) lines.push(...about, '')
      for (const task of own.filter((one) => one.section === section.id))
        lines.push(...linesOf(task, children, 0, kept))
    }
    while (lines.at(-1) === '') lines.pop()
    const path = `${pathOf(project)}.md`
    files.push({ kind: 'note', path, text: lines.length ? `${lines.join('\n')}\n` : '' })
  }
  return { format: 'todoist', files, lost: kept.words ? [WORDS] : [] }
}
const WORDS = 'Some repeating dates stay as words under their tasks'
const ELSEWHERE = '\0elsewhere'
const HEADER = ['TYPE', 'CONTENT', 'DESCRIPTION', 'PRIORITY', 'INDENT']
export function isTodoistCsv(text: string): boolean {
  const first = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? ''
  const columns = first.split(',').map((one) => one.trim().replace(/^"|"$/g, '').toUpperCase())
  return HEADER.every((name, at) => columns[at] === name)
}
function csvDate(said: string): { due: string; time?: string } | null {
  const [, due = '', hour, minute] = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(said.trim()) ?? []
  if (!civil(due)) return null
  return hour && Number(hour) < 24 && Number(minute) < 60
    ? { due, time: `${hour.padStart(2, '0')}:${minute ?? '00'}` }
    : { due }
}
function attachmentsIn(said: string): string {
  return said.replace(/\[\[file\s+(\{.*?\})\]\]/gs, (whole, json: string) => linkTo(parsed(json)) || whole)
}
function linkTo(said: unknown): string {
  const file = asRecord(said)
  const url = text(file.file_url) || text(file.url)
  if (!url) return ''
  const name = text(file.file_name) || text(file.title) || url
  const target = /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url
  return `[${linkWords(name)}](${target})`
}
const priorityOf = (said: number): Priority => (said >= 1 && said <= 4 ? (said as Priority) : NO_PRIORITY)
const personOf = (said: string) => said.replace(/\s*\(\d+\)\s*$/, '').trim()
export function csvProject(name: string, text: string, at: number): Account {
  const project: Project = { id: `csv-${at}`, name, inbox: /^inbox$/i.test(name), about: [] }
  const sections: Section[] = []
  const tasks: Task[] = []
  const [head = [], ...rows] = readCsv(text)
  const header = head.map((one) => one.trim().toUpperCase())
  const column = (row: readonly string[], named: string) => row[header.indexOf(named)]?.trim() ?? ''
  const open: Task[] = []
  let section: Section | undefined
  rows.forEach((row, index) => {
    const type = column(row, 'TYPE').toLowerCase()
    if (type === 'section') {
      section = {
        id: `${project.id}-s${index}`,
        project: project.id,
        name: column(row, 'CONTENT'),
        order: index,
        about: [column(row, 'DESCRIPTION')],
      }
      sections.push(section)
      open.length = 0
      return
    }
    if (type === 'meta') project.about?.push(column(row, 'DESCRIPTION'))
    if (type === 'note') {
      const said = attachmentsIn(column(row, 'CONTENT'))
      const task = open.at(-1)
      if (task) task.comments.push({ text: said })
      else (section ?? project).about?.push(said)
      return
    }
    if (type !== 'task') return
    const indent = Math.max(1, Number(column(row, 'INDENT')) || 1)
    open.length = Math.min(open.length, indent - 1)
    const parent = open.at(-1)
    const date = column(row, 'DATE')
    const when = csvDate(date)
    const duration = Number(column(row, 'DURATION')) * (column(row, 'DURATION_UNIT').toLowerCase() === 'day' ? 1440 : 1)
    const task: Task = {
      id: `${project.id}-t${index}`,
      project: project.id,
      text: column(row, 'CONTENT'),
      description: column(row, 'DESCRIPTION'),
      priority: priorityOf(Number(column(row, 'PRIORITY'))),
      ...given({
        section: section?.id,
        parent: parent?.id,
        due: when?.due,
        time: when?.time,
        repeats: when ? null : date,
        deadline: csvDate(column(row, 'DEADLINE'))?.due,
        duration: Math.max(0, duration),
        assignee: personOf(column(row, 'RESPONSIBLE')),
      }),
      labels: [],
      order: index,
      remind: [],
      comments: [],
    }
    tasks.push(task)
    open.push(task)
  })
  return { projects: [project], sections, tasks }
}
export async function readTodoistFiles(sources: readonly Source[]): Promise<ImportPlan> {
  const account: Account = { projects: [], sections: [], tasks: [] }
  const skipped: string[] = []
  let at = 0
  for (const source of sources) {
    const text = await source.text()
    if (!isTodoistCsv(text)) {
      skipped.push(source.path)
      continue
    }
    const name = nameOf(source.path)
      .replace(/\.csv$/i, '')
      .replace(/\s*\[\d+\]$/, '')
    const one = csvProject(name, text, at++)
    account.projects.push(...one.projects)
    account.sections.push(...one.sections)
    account.tasks.push(...one.tasks)
  }
  return { ...planOf(account), skipped }
}
const API = 'https://api.todoist.com/api/v1'
export type Fetch = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>
const text = written
const id = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
async function pages(get: Fetch, token: string, path: string, rows = 'results'): Promise<Said[]> {
  const out: Said[] = []
  let cursor: string | null = null
  for (let page = 0; page < 500; page++) {
    const join = path.includes('?') ? '&' : '?'
    const url = `${API}${path}${join}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    const response = await get(url, { headers: { Authorization: `Bearer ${token}` } })
    if (response.status === 401 || response.status === 403) throw new Error(REFUSED)
    if (!response.ok) throw new Error(UNREACHABLE)
    const said: unknown = await response.json().catch(quietly)
    if (!isRecord(said)) throw new Error(UNREACHABLE)
    out.push(...list(said[rows]))
    cursor = text(said.next_cursor) || null
    if (!cursor) break
  }
  return out
}
const REFUSED = 'Todoist did not take that token.'
function notOnThisPlan(error: unknown): Said[] {
  if (error instanceof Error && error.message === REFUSED) return []
  throw error
}
const UNREACHABLE = 'Todoist could not be reached.'
function dueOf(due: unknown): Pick<Task, 'due' | 'time' | 'zone' | 'repeats'> {
  if (!isRecord(due)) return {}
  const date = text(due.date)
  const day = date.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return {}
  const repeats = due.is_recurring === true && text(due.string) ? { repeats: text(due.string) } : {}
  const clock = /T(\d{2}):(\d{2})/.exec(date)
  if (!clock) return { due: day, ...repeats }
  const zone = text(due.timezone)
  if (date.endsWith('Z') && zone) {
    const local = wallClock(new Date(date), zone)
    if (local) return { due: local.day, time: local.time, zone, ...repeats }
  }
  return { due: day, time: `${clock[1]}:${clock[2]}`, ...repeats }
}
function taskOf(row: Said, people: ReadonlyMap<string, string>, remind: Remind[], comments: Comment[]): Task {
  const lasts = asRecord(row.duration)
  return {
    id: id(row.id),
    project: id(row.project_id),
    text: text(row.content),
    description: text(row.description),
    priority: priorityOf(5 - Number(row.priority)),
    ...dueOf(row.due),
    ...given({
      section: id(row.section_id),
      parent: id(row.parent_id),
      deadline: text(asRecord(row.deadline).date).slice(0, 10),
      duration: Math.max(0, Number(lasts.amount) * (lasts.unit === 'day' ? 1440 : 1)),
      done: row.checked === true ? dayOf(row.completed_at) : null,
      assignee: people.get(id(row.responsible_uid)),
    }),
    labels: Array.isArray(row.labels) ? row.labels.map(text).filter(Boolean) : [],
    order: Number(row.child_order) || 0,
    remind,
    comments,
  }
}
function remindOf(row: Said): Remind | null {
  if (row.is_deleted === true) return null
  if (text(row.type) === 'relative' && typeof row.minute_offset === 'number') return { before: row.minute_offset }
  const due = asRecord(row.due)
  const at = text(due.date)
  const found = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(at)
  if (!found?.[1] || !found[2]) return null
  const local = /Z$/i.test(at) ? (wallClock(new Date(at), text(due.timezone)) ?? wallClock(new Date(at))) : null
  return local ? { at: local.day, time: local.time } : { at: found[1], time: found[2] }
}
const commentOf = (row: Said): Comment => ({
  text: `${text(row.content)} ${linkTo(row.file_attachment)}`.trim(),
  ...given({ at: dayOf(row.posted_at) }),
})
export interface ApiOptions {
  completed?: boolean
  now?: Date
}
export async function readTodoistAccount(get: Fetch, token: string, options: ApiOptions = {}): Promise<Account> {
  const [projects, sections, open, reminders] = await Promise.all([
    pages(get, token, '/projects'),
    pages(get, token, '/sections'),
    pages(get, token, '/tasks'),
    pages(get, token, '/reminders').catch(notOnThisPlan),
  ])
  let done: Said[] = []
  if (options.completed) {
    const until = options.now ?? new Date()
    const since = new Date(until.getTime() - 89 * 86_400_000)
    done = await pages(
      get,
      token,
      `/tasks/completed/by_completion_date?since=${encodeURIComponent(since.toISOString())}&until=${encodeURIComponent(until.toISOString())}`,
      'items',
    )
  }
  const people = new Map<string, string>()
  for (const project of projects.filter((one) => one.is_shared === true)) {
    const those = await pages(get, token, `/projects/${id(project.id)}/collaborators`).catch(notOnThisPlan)
    for (const one of those) people.set(id(one.id), text(one.name) || text(one.email))
  }
  const reminds = grouped(reminders, (one) => [id(one.item_id)])
  const tasks: Task[] = []
  for (const row of [...open, ...done.map((one): Said => ({ ...one, checked: true }))]) {
    const comments =
      Number(row.note_count) > 0
        ? (await pages(get, token, `/comments?task_id=${encodeURIComponent(id(row.id))}`)).map(commentOf)
        : []
    const remind = (reminds.get(id(row.id)) ?? []).flatMap((one) => remindOf(one) ?? [])
    tasks.push(taskOf(row, people, remind, comments))
  }
  const live = (one: Said) => one.is_archived !== true && one.is_deleted !== true
  return {
    projects: projects.filter(live).map((one) => ({
      id: id(one.id),
      name: text(one.name),
      ...given({ parent: id(one.parent_id) }),
      inbox: one.inbox_project === true || one.is_inbox_project === true,
      about: [text(one.description)],
    })),
    sections: sections.filter(live).map((one) => ({
      id: id(one.id),
      project: id(one.project_id),
      name: text(one.name),
      order: Number(one.section_order) || 0,
    })),
    tasks,
  }
}
