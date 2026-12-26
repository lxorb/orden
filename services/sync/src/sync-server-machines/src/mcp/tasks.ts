import {
  type Context,
  labelsChanged,
  occurrenceOf,
  otherOccurrence,
  overLimit,
  TICK_NOT_AGAIN,
  dueMoment,
  isClock,
  isDay,
  parseRule,
  type Row,
  ruleText,
  tickedOver,
  timesWith,
  timeWithoutDay,
  todoTimes,
  type TodoTimes,
} from '@orden/bases'
import { linkContext } from '@orden/bases/links'
import { TODO_TOOLS, todoRev, unreadTodo } from '@orden/contracts'
import { PROTECTED, shutFor, objectIn, type Shut, type Env, type Note } from '../../../sync-server/src/api'
import {
  baseRowsOf,
  blobKey,
  cleanPath,
  heldInbox,
  isMarkdown,
  MOVED,
  wordsNotesIn,
  writeInbox,
} from '../../../sync-server-engine/src/api'
import {
  AgentError,
  clockOf,
  filledTemplate,
  noteName,
  queryBase,
  readBase,
  rowPlace,
  rowTemplate,
  rowWords,
  viewNamed,
} from '@orden/bases/agent'
import { copyBase, type InboxChange, inboxFits, InboxWriter, mergedInbox } from '@orden/sync-core'
import { isCanvasTarget, isPagesTarget } from '@orden/markdown/links'
import { askedSpace, HIDDEN, hiddenPath, marked, putNote, type Space, spaceSource, wordsAt } from './tools'
import { object, string, tool } from './tool'
import type { TokenRow } from './tokens'
import { zoneOf } from './zone'

const MOST_READ = 2000
export const TASK_TOOLS = [
  ...Object.entries(TODO_TOOLS).map(([name, { description, inputSchema }]) =>
    tool(name, description, inputSchema.properties, 'required' in inputSchema ? inputSchema.required : []),
  ),
  tool(
    'query_base',
    'A view of a base as rows: its groups, the columns it shows and its summaries. `path` of a .base file, or the base as `yaml`.',
    { space: string, path: string, yaml: string, view: string },
    ['space'],
  ),
  tool(
    'add_row',
    'Make a note as a row of a base: in the folder its filters look in, with the tags and values they ask for, from its template, then `properties`.',
    { space: string, base: string, view: string, title: string, properties: object },
    ['space', 'base'],
  ),
]
type Args = Record<string, unknown>
class Said extends Error {}
const words = (args: Args, name: string): string | undefined => {
  const value = args[name]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
async function rowsOf(env: Env, space: Space, shut: Shut): Promise<{ rows: Row[]; partial: boolean }> {
  const listed = await wordsNotesIn(env, space.id, MOST_READ + 1)
  const held = listed.slice(0, MOST_READ).filter((one) => isMarkdown(one.path) && !shut(space.id, one.path))
  return { rows: await baseRowsOf(env, space, held), partial: listed.length > MOST_READ }
}
type Writable = Pick<Space, 'id' | 'name' | 'user_id'> & { shut?: Shut; zone?: string; me: string }
function mayReach(space: Writable, path: string): void {
  if (space.shut?.(space.id, path)) throw new Said(PROTECTED(path))
}
async function reachedWords(env: Env, space: Writable, path: string): Promise<string | null> {
  mayReach(space, path)
  return wordsAt(env, space.id, path)
}
async function templateAt(env: Env, space: Writable, link: string): Promise<string | null> {
  const path = notePath(link)
  const named = await reachedWords(env, space, path)
  if (named !== null) return named
  const fold = (one: string) => one.normalize('NFC').toLowerCase()
  const wanted = fold(path)
  const { results } = await env.DB.prepare(
    "select path from notes where space_id = ? and deleted = 0 and kind != 'file' order by path",
  )
    .bind(space.id)
    .all<{ path: string }>()
  const found = results.find(
    (one) => (fold(one.path) === wanted || fold(one.path).endsWith(`/${wanted}`)) && !space.shut?.(space.id, one.path),
  )
  return found ? reachedWords(env, space, found.path) : null
}
function notePath(asked: string): string {
  const named = asked.trim()
  if (isCanvasTarget(named) || isPagesTarget(named)) throw new Said(`${asked} is not a note.`)
  const path = cleanPath(isMarkdown(named) ? named : `${named}.md`)
  if (!path) throw new Said(`${asked} is not a note path.`)
  return path
}
class Moved extends Error {
  constructor(readonly path: string) {
    super(`${path} moved`)
  }
}
async function written(env: Env, space: Writable, path: string, words: string, read: Note | null): Promise<string> {
  mayReach(space, path)
  const put = await putNote(env, space, path, words, undefined, read, undefined, space.me)
  if (put === MOVED) throw new Moved(path)
  if (typeof put === 'string') throw new Said(put)
  return put.path
}
function contextNow(zone: string | undefined): Context {
  return clockOf(new Date(), zone ?? 'UTC')
}
async function baseText(env: Env, space: Space, path: string): Promise<string | null> {
  const file = await env.DB.prepare(
    "select hash from notes where space_id = ? and path = ? and deleted = 0 and kind = 'file'",
  )
    .bind(space.id, path)
    .first<{ hash: string }>()
  if (!file) return null
  const object = await env.NOTES.get(blobKey(file.hash))
  return object ? object.text() : null
}
async function readBaseAt(env: Env, space: Space & Writable, asked: string) {
  const path = asked.replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (!/\.base$/i.test(path) || path.split('/').some((part) => !part || part === '..')) {
    throw new Said(`${asked} is not a .base file.`)
  }
  mayReach(space, path)
  const text = await baseText(env, space, path)
  if (text === null) throw new Said(`No base at ${path}.`)
  try {
    return { path, base: readBase(text) }
  } catch (error) {
    throw new Said(`${path} does not read: ${String(error)}`)
  }
}
type Asked = Space & { shut: Shut; zone: string; me: string }
async function spaceOf(env: Env, token: TokenRow, args: Args, seen: Space[]): Promise<Asked> {
  const asked = await askedSpace(env, token.user_id, args)
  if (typeof asked === 'string') throw new Said(asked)
  const [shut, zone] = await Promise.all([shutFor(env, token.user_id), zoneOf(env, token.user_id)])
  const space = { ...asked, shut, zone, me: token.user_id }
  seen.push(space)
  return space
}
async function writableSpace(env: Env, token: TokenRow, args: Args, seen: Space[]): Promise<Asked> {
  mayWrite(token)
  const space = await spaceOf(env, token, args, seen)
  if (space.role === 'read') throw new Said(`${space.name} was shared with you to read, not to write.`)
  return space
}
type Fields = Record<string, unknown>
interface Todo {
  id: string
  title: string
  description: string
  labels: string[]
  start: string | null
  startTime: string | null
  deadline: string | null
  deadlineTime: string | null
  repeat: string | null
  priority: number
  done: boolean
  subtasks: unknown[]
  order: number
}
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
function todoOf(id: string, fields: Fields): Todo | null {
  if (fields.kind !== 'todo' || fields.gone === true || typeof fields.title !== 'string') return null
  const priority = fields.priority
  return {
    id,
    title: fields.title,
    description: typeof fields.description === 'string' ? fields.description : '',
    labels: texts(fields.labels),
    ...todoTimes(fields),
    repeat: typeof fields.repeat === 'string' && fields.repeat !== '' ? fields.repeat : null,
    priority: typeof priority === 'number' && [0, 1, 2, 3].includes(priority) ? priority : 0,
    done: fields.done === true,
    subtasks: Array.isArray(fields.subtasks) ? fields.subtasks : [],
    order: typeof fields.order === 'number' ? fields.order : 0,
  }
}
async function heldTodos(env: Env, userId: string): Promise<Map<string, Fields>> {
  const { results } = await env.DB.prepare('select id, fields from inbox_items where user_id = ? order by seq')
    .bind(userId)
    .all<{ id: string; fields: string }>()
  const out = new Map<string, Fields>()
  for (const row of results) {
    const fields = objectIn(row.fields)
    if (fields) out.set(row.id, fields)
  }
  return out
}
function clearedOr(args: Args, name: string, is: (value: unknown) => value is string, what: string) {
  const value = args[name]
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (!is(value)) throw new Said(`${name} is ${what}.`)
  return value
}
const dayArg = (args: Args, name: string) => clearedOr(args, name, isDay, 'a day as YYYY-MM-DD')
const timeArg = (args: Args, name: string) => clearedOr(args, name, isClock, 'a time as HH:MM')
function patchOf(args: Args, was?: Todo): Fields {
  const patch: Fields = {}
  const title = words(args, 'title')
  if (title !== undefined) patch.title = title
  else if (args.title !== undefined && args.title !== null) throw new Said('A todo needs a title.')
  if (typeof args.description === 'string') patch.description = args.description
  const add = Array.isArray(args.addLabels) ? texts(args.addLabels) : undefined
  const remove = Array.isArray(args.removeLabels) ? texts(args.removeLabels) : undefined
  if (Array.isArray(args.labels) || add || remove) {
    const labels = Array.isArray(args.labels) ? texts(args.labels) : undefined
    patch.labels = labelsChanged(was?.labels ?? [], {
      ...(labels ? { labels } : {}),
      ...(add ? { add } : {}),
      ...(remove ? { remove } : {}),
    })
  }
  const over = overLimit(patch, was)
  if (over) throw new Said(over)
  const times: { -readonly [K in keyof TodoTimes]?: TodoTimes[K] } = {}
  for (const name of ['start', 'deadline'] as const) {
    const day = dayArg(args, name)
    if (day !== undefined) times[name] = day
    const time = timeArg(args, `${name}Time`)
    if (time !== undefined) times[`${name}Time`] = time
  }
  const dayless = timeWithoutDay(times, was)
  if (dayless) throw new Said(`${dayless} needs a ${dayless === 'startTime' ? 'start' : 'deadline'}.`)
  Object.assign(patch, was ? timesWith(times, was) : times)
  if (args.priority != null) {
    if (![0, 1, 2, 3].includes(args.priority as number)) throw new Said('priority is 0, 1, 2 or 3.')
    patch.priority = args.priority
  }
  if (args.repeat !== undefined) patch.repeat = ruleArg(args.repeat)
  if (typeof args.done === 'boolean') patch.done = args.done
  return patch
}
function ruleArg(value: unknown): string | null {
  if (value === null || value === '') return null
  const rule = typeof value === 'string' ? parseRule(value) : null
  if (!rule) throw new Said('repeat is a rule like "every 3 days", or "every! 10 days" to count from when it is done.')
  return ruleText(rule)
}
const newTodoId = () => `t${crypto.randomUUID().replace(/-/g, '').slice(0, 15)}`
function undone(subtasks: unknown[]): unknown[] {
  return subtasks.map((one) => {
    if (typeof one !== 'string') return one
    const held = objectIn(one)
    return held ? JSON.stringify({ ...held, done: false }) : one
  })
}
const NO_TODO = (id: string): string => `There is no todo ${id}.`
const shown = (todo: Todo | null) => todo && { ...todo, rev: todoRev(todo) }
async function keep(
  env: Env,
  userId: string,
  id: string,
  fields: Fields,
  judge: Parameters<typeof writeInbox>[4],
  copyOf?: Fields,
): Promise<void> {
  const held = await heldInbox(env, userId, id)
  const keys = Object.keys(fields)
  const stamp = new InboxWriter(() => Date.now()).stamp(keys.map((key) => held?.stamps[key]))
  const stamps = Object.fromEntries(keys.map((key) => [key, stamp]))
  const base = copyOf && copyBase(held, { fields: copyOf as InboxChange['fields'] })
  const change = { id, fields: fields as InboxChange['fields'], stamps, ...(base && { base }) }
  if (!inboxFits({ id, ...mergedInbox(held, change) })) {
    throw new Said('That would make the todo too large for a device to read. Say it in fewer words.')
  }
  const kept = await writeInbox(env, userId, [change], 'mcp', judge)
  if (kept === 'full') throw new Said('That is more todos than an account keeps.')
  if (kept === 'busy')
    throw new Said(`Other changes to todo ${id} kept arriving first, so this one was not kept: try again.`)
}
async function list(env: Env, token: TokenRow, args: Args): Promise<unknown> {
  if (args.limit != null && !(Number.isInteger(args.limit) && Number(args.limit) > 0)) {
    throw new Said('limit is a whole number of todos, one or more.')
  }
  const limit = typeof args.limit === 'number' ? args.limit : 50
  const label = words(args, 'label')
  const withDone = args.done === true
  const todos = [...(await heldTodos(env, token.user_id))]
    .map(([id, fields]) => todoOf(id, fields))
    .filter((one): one is Todo => one !== null)
    .filter((one) => withDone || !one.done)
    .filter((one) => label === undefined || one.labels.includes(label))
    .sort((a, b) => {
      const [first, second] = [dueMoment(a), dueMoment(b)]
      if (first !== second) {
        if (first === null) return 1
        if (second === null) return -1
        return first < second ? -1 : 1
      }
      return b.priority - a.priority || a.order - b.order
    })
  return { total: todos.length, todos: todos.slice(0, limit).map(shown) }
}
function mayWrite(token: TokenRow): void {
  if (token.read_only) throw new Said('This token may only read. Allow writing in Orden’s settings first.')
}
async function add(env: Env, token: TokenRow, args: Args): Promise<unknown> {
  mayWrite(token)
  const patch = patchOf(args)
  if (typeof patch.title !== 'string') throw new Said('A todo needs a title.')
  const held = await heldTodos(env, token.user_id)
  const order = [...held].reduce((most, [id, fields]) => Math.max(most, todoOf(id, fields)?.order ?? 0), 0)
  const id = newTodoId()
  const fields: Fields = {
    kind: 'todo',
    description: '',
    labels: [],
    start: null,
    deadline: null,
    priority: 0,
    subtasks: [],
    ...patch,
    done: false,
    doneAt: null,
    order: order + 1,
    created: Date.now(),
  }
  await keep(env, token.user_id, id, fields, null)
  return shown(todoOf(id, fields))
}
async function update(env: Env, token: TokenRow, args: Args): Promise<unknown> {
  mayWrite(token)
  const id = words(args, 'id')
  if (id === undefined) throw new Said('update_task takes the id of a todo.')
  const was = (await heldTodos(env, token.user_id)).get(id)
  const before = was ? todoOf(id, was) : null
  if (!was || !before) throw new Said(NO_TODO(id))
  const patch = patchOf(args, before)
  const change = async (fields: Fields) => {
    await keep(env, token.user_id, id, fields, (held) => {
      const now = held && todoOf(id, held.fields)
      const refused = now ? unreadTodo(now, fields, words(args, 'if_rev')) : NO_TODO(id)
      if (refused !== null) throw new Said(refused)
    })
    return shown(todoOf(id, { ...was, ...fields }))
  }
  const seen = args.occurrence === null ? undefined : dayArg(args, 'occurrence')
  const to = todoOf(id, { ...was, ...patch })
  if (patch.done === true && !before.done && to) {
    const day = occurrenceOf(before)
    if (before.repeat && seen !== undefined && seen !== day) {
      throw new Said(`${otherOccurrence(day)}; ${TICK_NOT_AGAIN}.`)
    }
    const over = to.repeat === null ? null : tickedOver(to, clockOf(new Date(), await zoneOf(env, token.user_id)).today)
    if (over) {
      if (patch.title !== undefined || patch.description !== undefined) {
        const { title, description, if_rev, ...tick } = args
        await update(env, token, { id, title, description, if_rev })
        return update(env, token, tick)
      }
      const copied = { ...was, ...patch, done: true, doneAt: Date.now(), repeat: null, gone: false }
      await keep(env, token.user_id, over.copy, copied, null, was)
      return change({ ...patch, ...over.next, done: false, subtasks: undone(to.subtasks) })
    }
  }
  if (patch.done === before.done) delete patch.done
  else if (typeof patch.done === 'boolean') patch.doneAt = patch.done ? Date.now() : null
  return Object.keys(patch).length ? change(patch) : shown(before)
}
async function query(env: Env, token: TokenRow, args: Args, seen: Space[]): Promise<unknown> {
  const space = await spaceOf(env, token, args, seen)
  const yaml = typeof args.yaml === 'string' ? args.yaml : undefined
  const path = words(args, 'path')
  let base
  if (yaml !== undefined) {
    try {
      base = readBase(yaml)
    } catch (error) {
      throw new Said(`The yaml does not read: ${String(error)}`)
    }
  } else if (path) {
    base = (await readBaseAt(env, space, path)).base
  } else {
    throw new Said('Say the path of a .base file, or the base as yaml.')
  }
  const { rows, partial } = await rowsOf(env, space, space.shut)
  const answer = queryBase(base, words(args, 'view'), rows, {
    ...contextNow(space.zone),
    ...linkContext(rows),
  })
  return partial ? { ...answer, partial } : answer
}
async function addRow(env: Env, token: TokenRow, args: Args, seen: Space[]): Promise<unknown> {
  const space = await writableSpace(env, token, args, seen)
  const { path: basePath, base } = await readBaseAt(env, space, words(args, 'base') ?? '')
  const properties = args.properties ?? {}
  if (typeof properties !== 'object' || Array.isArray(properties)) {
    throw new Said('properties is an object of property names and values.')
  }
  const where = rowPlace(base, viewNamed(base, words(args, 'view')))
  const folder = where.folder ?? basePath.slice(0, Math.max(0, basePath.lastIndexOf('/')))
  const template = await rowTemplate(where.template, (link) => templateAt(env, space, link))
  const clock = contextNow(space.zone)
  const name = noteName(words(args, 'title') ?? 'Untitled')
  for (let counter = 1; counter < 100; counter++) {
    const title = counter === 1 ? name : `${name} ${counter}`
    const file = `${title}.md`
    const asked = folder ? `${folder}/${file}` : file
    const path = cleanPath(asked)
    if (!path) throw new Said(`${asked} is not a note path.`)
    if (hiddenPath(path)) throw new Said(HIDDEN(path))
    if ((await reachedWords(env, space, path)) !== null) continue
    let landed
    try {
      landed = await written(
        env,
        space,
        path,
        rowWords(filledTemplate(template, title, clock), where.properties, properties as Args),
        null,
      )
    } catch (error) {
      if (error instanceof Moved) continue
      throw error
    }
    return { path: landed, created: true, space: space.name }
  }
  throw new Said(`${name} is taken a hundred times over.`)
}
const RUNS: Record<string, (env: Env, token: TokenRow, args: Args, seen: Space[]) => Promise<unknown>> = {
  list_tasks: list,
  add_task: add,
  update_task: update,
  query_base: query,
  add_row: addRow,
}
function sourceOf(seen: readonly Space[]): string | null {
  const sources = [...new Set(seen.map(spaceSource).filter((one) => one !== null))]
  return sources.length ? sources.join(', ') : null
}
export async function callTaskTool(env: Env, token: TokenRow, name: string, args: Args): Promise<string> {
  const run = RUNS[name]
  if (!run) return `No tool called ${name}.`
  const seen: Space[] = []
  try {
    const answer = JSON.stringify(await run(env, token, args, seen))
    return marked(sourceOf(seen), answer)
  } catch (error) {
    if (error instanceof Said || error instanceof AgentError) return marked(sourceOf(seen), error.message)
    throw error
  }
}
