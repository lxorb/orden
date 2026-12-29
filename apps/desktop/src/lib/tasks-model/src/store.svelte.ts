import { otherOccurrence, timesWith, timeWithoutDay } from '@orden/bases'
import { err, failure, ok, type Result, turned, unlike, unawaited } from '@orden/contracts'
import type { InboxFields } from '@orden/sync-core'
import { dayOf, log, oneAtATime, sentQuiet } from '../../platform/src/api'
import { type Judge, NO_TURNS, TodoRecords, type TodoDisk, type TodoServer, type Turns } from './records'
import { nextOrder } from './query'
import { type Board, type BoardChange, BOARD_ID, boardFields, boardOf } from './board'
import {
  checkedPatch,
  fieldsOf,
  fitsOneChange,
  KIND,
  newId,
  occurrenceOf,
  type Todo,
  type TodoChange,
  todoOf,
  type TodoPatch,
} from './todo'

const SEND_AFTER = 1500
export interface Opening {
  readonly owner: string | null
  readonly server: TodoServer | null
}
export interface TodoList {
  shows(id: string): boolean
  stay(id: string): () => void
}
export const NO_LIST = null
export const BY_HAND = 'by hand'
export interface ByAgent {
  readonly unread: (now: Todo) => string | null
}
export interface StoreWorld {
  started(): Promise<void>
  openDisk(owner: string | null): Promise<TodoDisk>
  now(): number
}
class Unread extends Error {}
class There extends Error {}
const onlyNew: Judge = (was) => {
  if (was) throw new There()
}
const NOT_KEPT = err(failure('tasks-model', 'failed', 'the todo was not kept'))
const missing = (what: string) => err(failure('tasks-model', 'missing', what))
const refused = (what: string) => err(failure('tasks-model', 'invalid', what))
const stale = (what: string) => err(failure('tasks-model', 'conflict', what))
const DAYLESS = { startTime: 'startTime needs a start', deadlineTime: 'deadlineTime needs a deadline' } as const
const MOVED_BY_TICK = ['start', 'deadline', 'repeat', 'done'] as const
const RULE = 'repeat is a rule like "every 3 days" or "every! 10 days"'
interface Moved {
  readonly was: Todo
  readonly copy: string
  readonly turns: Turns
}
interface Open {
  readonly owner: string | null
  readonly records: TodoRecords
  readonly close: () => void
}
const tools = () => Promise.all([import('@orden/bases'), import('@orden/bases/occurrence')])
type Tools = Awaited<ReturnType<typeof tools>>
function checked(patch: TodoPatch, [{ parseRule, ruleText }]: Tools, was?: Todo): Result<TodoPatch> {
  const plain = checkedPatch(patch, was)
  if (!plain.ok) return plain
  const dayless = timeWithoutDay(plain.value, was)
  if (dayless) return refused(DAYLESS[dayless])
  const timed = was ? timesWith(plain.value, was) : plain.value
  if (typeof timed.repeat !== 'string') return ok(timed)
  const rule = parseRule(timed.repeat)
  return rule ? ok({ ...timed, repeat: ruleText(rule) }) : refused(RULE)
}
export class TodoStore {
  todos = $state.raw<readonly Todo[]>([])
  board = $state<Board>(boardOf(null))
  private open = $state.raw<Open | null>(null)
  private moved = $state.raw<readonly Moved[]>([])
  private owner: string | null | undefined = undefined
  private server: TodoServer | null = null
  private opening: Promise<void> = Promise.resolve()
  private readonly sendSoon = sentQuiet(() => void this.exchange(), SEND_AFTER)
  constructor(private readonly world: StoreWorld) {}
  get openedFor(): string | null | undefined {
    return this.open?.owner
  }
  opened(how: Opening): Promise<void> {
    this.server = how.server
    this.owner = how.owner
    const opening = this.settled()
    if (this.server) unawaited(this.exchange())
    return opening
  }
  private settled(owner = this.owner): Promise<void> {
    this.opening = this.opening
      .then(() => (owner === undefined || owner === this.openedFor ? undefined : this.switchTo(owner)))
      .catch((error: unknown) => {
        log('warn', `the todos did not open: ${String(error)}`)
      })
    return this.opening
  }
  private async switchTo(owner: string | null): Promise<void> {
    this.open?.close()
    this.open = null
    this.told()
    const disk = await this.world.openDisk(owner)
    const records = new TodoRecords(
      disk,
      () => this.world.now(),
      () => this.told(),
    )
    const { look, stop } = disk.follow(() => records.load())
    const close = () => {
      stop()
      disk.close()
    }
    try {
      await look()
      if (owner !== null) await this.carry(records)
    } catch (error) {
      close()
      throw error
    }
    if (this.owner !== owner) {
      close()
      return
    }
    this.open = { owner, records, close }
    this.told()
  }
  private async carry(into: TodoRecords): Promise<void> {
    const local = await this.world.openDisk(null)
    try {
      const items = await local.items()
      if (!items.length) return
      await into.adopt(items)
      await local.drop(items)
    } finally {
      local.close()
    }
  }
  private told(): void {
    const records = this.open?.records
    this.board = boardOf(records?.fieldsOf(BOARD_ID) ?? null)
    this.todos = records
      ? records
          .entries()
          .map(({ id, fields }) => todoOf(id, fields))
          .filter((one): one is Todo => one !== null)
      : []
  }
  private async write(records: TodoRecords, ...change: Parameters<TodoRecords['change']>): Promise<Result<Turns>> {
    let turns: Turns
    try {
      turns = await records.change(...change)
    } catch (error) {
      if (error instanceof There) return ok(NO_TURNS)
      if (error instanceof Unread) return err(failure('tasks-model', 'refused', error.message))
      log('warn', `the todos were not kept: ${String(error)}`)
      return NOT_KEPT
    }
    if (this.server) this.sendSoon()
    return ok(turns)
  }
  private async wrote(
    records: TodoRecords,
    id: string,
    fields: InboxFields,
    judge: Judge | null,
    ...also: Parameters<TodoRecords['change']>[0]
  ): Promise<Result<Todo>> {
    return this.shown(records, id, await this.write(records, [...also, { id, fields }], judge))
  }
  private shown(records: TodoRecords, id: string, kept: Result<Turns>): Result<Todo> {
    const now = todoOf(id, records.fieldsOf(id) ?? {})
    return kept.ok ? (now ? ok(now) : missing(`no todo ${id}`)) : kept
  }
  async ready(): Promise<boolean> {
    return (await this.openRecords()) !== null
  }
  private async openRecords(): Promise<TodoRecords | null> {
    await this.world.started()
    await this.settled()
    return this.open?.records ?? null
  }
  todo(id: string): Todo | null {
    return this.todos.find((one) => one.id === id) ?? null
  }
  private onDate(id: string, seen: string | null | undefined): Todo | null {
    const own = this.todo(id)
    if (!own || seen === undefined || occurrenceOf(own) === seen) return own
    const copy = this.todos.find((one) => one.id.startsWith(`${id}-`) && occurrenceOf(one) === seen)
    return copy ?? (own.repeat === null ? own : null)
  }
  ticked(id: string, seen: string | null | undefined): boolean | null {
    const on = this.onDate(id, seen)
    return on && (on.done || (seen === undefined && this.moved.some((one) => one.was.id === id)))
  }
  async tick(id: string, seen: string | null | undefined, done: boolean): Promise<Result<Todo>> {
    const on = this.onDate(id, seen)
    if (!on) return missing(`no todo ${id} on that date`)
    const last = !done && !this.todo(id)?.done && this.moved.some((one) => one.copy === on.id)
    return on.id === id || last ? this.change(BY_HAND, id, { done }, seen) : this.change(BY_HAND, on.id, { done })
  }
  async add(from: TodoList | null, patch: TodoPatch & { title: string }, id = newId()): Promise<Result<Todo>> {
    const made = await this.made(patch, id)
    if (made.ok) from?.stay(made.value.id)()
    return made
  }
  private async made(patch: TodoPatch & { title: string }, id: string): Promise<Result<Todo>> {
    const records = await this.openRecords()
    if (!records) return NOT_KEPT
    const read = checked(patch, await tools())
    if (!read.ok) return read
    const now = this.world.now()
    const fields = fieldsOf({
      description: '',
      labels: [],
      start: null,
      deadline: null,
      priority: 0,
      done: false,
      subtasks: [],
      repeat: null,
      order: nextOrder(this.todos),
      ...read.value,
    })
    const whole = { ...fields, kind: KIND, created: now, doneAt: null }
    const fits = fitsOneChange(id, whole)
    return fits.ok ? this.wrote(records, id, whole, onlyNew) : fits
  }
  async change(
    from: TodoList | typeof BY_HAND | ByAgent,
    id: string,
    change: TodoChange,
    seen?: string | null,
  ): Promise<Result<Todo>> {
    if (from === BY_HAND) return this.changed(null, id, change, seen)
    if ('unread' in from) {
      const judge: Judge = (held, item) => {
        if (item.id !== id) return
        const now = todoOf(id, held?.fields ?? {})
        const why = now ? from.unread(now) : `no todo ${id}`
        if (why !== null) throw new Unread(why)
      }
      return this.changed(judge, id, change, seen)
    }
    const leave = from.shows(id) ? from.stay(id) : undefined
    try {
      return await this.changed(null, id, change, seen)
    } finally {
      leave?.()
    }
  }
  private async changed(
    judge: Judge | null,
    id: string,
    change: TodoChange,
    seen?: string | null,
  ): Promise<Result<Todo>> {
    await this.openRecords()
    const first = this.todo(id)
    const saw = seen !== undefined ? seen : first ? occurrenceOf(first) : undefined
    const loaded = await tools()
    const records = await this.openRecords()
    if (!records) return NOT_KEPT
    const was = this.todo(id)
    if (!was) return missing(`no todo ${id}`)
    const read = checked(typeof change === 'function' ? change(was) : change, loaded, was)
    if (!read.ok) return read
    const patch = read.value
    const back = this.moved.find((one) => one.was.id === id)
    const only = Object.keys(patch).length === 1
    const byTick = !was.done || records.together(id, MOVED_BY_TICK)
    if (only && patch.done === false && byTick && back) return this.moveBack(records, was, back)
    const fields = fieldsOf(patch)
    if (patch.done === was.done) delete fields.done
    else if (patch.done !== undefined) fields.doneAt = patch.done ? this.world.now() : null
    if (!Object.keys(fields).length) return ok(was)
    const fits = fitsOneChange(id, { ...records.fieldsOf(id), ...fields })
    if (!fits.ok) return fits
    if (patch.done !== true || was.done) return this.wrote(records, id, fields, judge)
    const day = occurrenceOf(was)
    if (was.repeat !== null && saw !== undefined && saw !== day) return stale(otherOccurrence(day))
    const to = { ...was, ...patch }
    const over = loaded[1].tickedOver(to, dayOf(this.world.now()))
    return over ? this.moveOn(records, was, patch, to, over, judge) : this.wrote(records, id, fields, judge)
  }
  private async moveOn(
    records: TodoRecords,
    was: Todo,
    patch: TodoPatch,
    to: Todo,
    { copy, next }: { copy: string; next: TodoPatch },
    judge: Judge | null,
  ): Promise<Result<Todo>> {
    const now = this.world.now()
    const subtasks = to.subtasks.map((one) => ({ ...one, done: false }))
    const fields = fieldsOf({ ...patch, ...next, done: false, subtasks })
    const done = {
      ...fieldsOf({ ...to, done: true, repeat: null }),
      kind: KIND,
      created: now,
      doneAt: now,
      gone: false,
    }
    const both = [
      { id: copy, fields: done, doneCopy: true as const },
      { id: was.id, fields },
    ]
    const kept = await this.write(records, both, judge)
    const shown = this.shown(records, was.id, kept)
    if (kept.ok && shown.ok) {
      const others = this.moved.filter((one) => one.was.id !== was.id)
      this.moved = [...others, { was, copy, turns: kept.value }]
    }
    return shown
  }
  private async moveBack(records: TodoRecords, was: Todo, back: Moved): Promise<Result<Todo>> {
    const turnedBack = (id: string, since: InboxFields = {}, also: InboxFields = {}): InboxFields => {
      const now = records.fieldsOf(id)
      const turn = back.turns.get(id)
      const next: InboxFields = {
        ...(turn?.before && turn.before.gone !== true
          ? turned(now, { ...turn.after, ...since }, turn.before)
          : { ...now, gone: true }),
        ...also,
      }
      return Object.fromEntries(unlike(now, next).map((key) => [key, next[key] ?? null]))
    }
    const subtasks = was.subtasks.map((one) => ({
      ...one,
      done: one.done || back.was.subtasks.some((old) => old.id === one.id && old.done),
    }))
    const { start, deadline, repeat, done, doneAt } = was
    const moved = { ...fieldsOf({ start, deadline, repeat, done }), doneAt }
    const since = records.together(was.id, MOVED_BY_TICK) ? moved : {}
    const open = turnedBack(was.id, since, fieldsOf({ subtasks }))
    const copy = { id: back.copy, fields: turnedBack(back.copy), doneCopy: true as const }
    const wrote = await this.wrote(records, was.id, open, null, copy)
    if (wrote.ok) this.moved = this.moved.filter((one) => one !== back)
    return wrote
  }
  private async pastDone(records: TodoRecords): Promise<void> {
    const [, { movedPast }] = await tools()
    const today = dayOf(this.world.now())
    const isDone = (id: string) => this.todo(id)?.done === true
    const changes = this.todos.flatMap((one) => {
      const past = !one.done && records.together(one.id, MOVED_BY_TICK) ? movedPast(one, isDone, today) : null
      if (!past) return []
      const doneAt = past.last === null ? null : (this.todo(past.last)?.doneAt ?? null)
      return [{ id: one.id, fields: { ...fieldsOf({ ...past.next, done: past.last !== null }), doneAt } }]
    })
    if (changes.length) await this.write(records, changes, null, true)
  }
  async remove(id: string): Promise<Result<void>> {
    const records = await this.openRecords()
    if (!records) return NOT_KEPT
    if (!this.todo(id)) return missing(`no todo ${id}`)
    const kept = await this.write(records, [{ id, fields: { gone: true } }], null)
    return kept.ok ? ok(undefined) : kept
  }
  async restore(id: string): Promise<Result<Todo>> {
    const records = await this.openRecords()
    if (!records) return NOT_KEPT
    if (records.fieldsOf(id)?.gone !== true) return missing(`no deleted todo ${id}`)
    return this.wrote(records, id, { gone: false }, null)
  }
  async arrange(change: BoardChange): Promise<Result<Board>> {
    const records = await this.openRecords()
    if (!records) return NOT_KEPT
    const fields = boardFields(change, records.fieldsOf(BOARD_ID))
    const wrote = await this.write(records, [{ id: BOARD_ID, fields }], null)
    return wrote.ok ? ok(this.board) : wrote
  }
  readonly exchange = oneAtATime(() => this.exchanged())
  private async exchanged(): Promise<boolean> {
    await this.settled()
    const { server, open } = this
    if (!server || !open || open.owner !== this.owner) return false
    try {
      const whole = await open.records.exchange(server)
      await this.pastDone(open.records)
      return whole
    } catch (error) {
      log('info', `the todos did not reach the account: ${String(error)}`)
      return false
    }
  }
}
