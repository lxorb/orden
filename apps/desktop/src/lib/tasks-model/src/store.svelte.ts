import { otherOccurrence, timesWith, timeWithoutDay } from '@orden/bases'
import { err, failure, ok, type Result, turned, unlike } from '@orden/contracts'
import type { InboxFields } from '@orden/sync-core'
import { type Kept, TodoRecords, type TodoDisk, type TodoServer } from './records'
import { dayOf, nextOrder } from './query'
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
export interface OpenedDisk extends TodoDisk {
  close(): void
  clear(): Promise<void>
}
export interface Opening {
  readonly owner: string | null
  readonly server: TodoServer | null
  readonly device: string
}
export interface StoreWorld {
  openDisk(owner: string | null): Promise<OpenedDisk>
  now(): number
  channel(name: string):
    | (Pick<BroadcastChannel, 'postMessage' | 'close'> & {
        onmessage: ((event: MessageEvent) => void) | null
      })
    | null
  warn(message: string): void
  later(run: () => void, ms: number): () => void
}
const missing = (what: string) => err(failure('tasks-model', 'missing', what))
const refused = (what: string) => err(failure('tasks-model', 'invalid', what))
const stale = (what: string) => err(failure('tasks-model', 'conflict', what))
const DAYLESS = { startTime: 'startTime needs a start', deadlineTime: 'deadlineTime needs a deadline' } as const
const RULE = 'repeat is a rule like "every 3 days" or "every! 10 days"'
interface Moved {
  readonly was: Todo
  readonly copy: string
  readonly before: InboxFields | null
  readonly after: InboxFields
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
  todos = $state<readonly Todo[]>([])
  board = $state<Board>(boardOf(null))
  answers = $state<boolean | null>(null)
  openedFor = $state<string | null | undefined>(undefined)
  private records: TodoRecords | null = null
  private moved: readonly Moved[] = []
  private disk: OpenedDisk | null = null
  private owner: string | null | undefined = undefined
  private server: TodoServer | null = null
  private device = 'device'
  private opening: Promise<void> = Promise.resolve()
  private exchanging: Promise<boolean> | null = null
  private again = false
  private channel: ReturnType<StoreWorld['channel']> = null
  private cancelSend: () => void = () => undefined
  private readonly listeners: (() => void)[] = []
  constructor(private readonly world: StoreWorld) {}
  opened(how: Opening): Promise<void> {
    this.server = how.server
    this.device = how.device
    if (how.owner === this.owner) {
      if (this.server) void this.opening.then(() => this.exchange())
      return this.opening
    }
    this.owner = how.owner
    this.opening = this.opening
      .then(() => this.switchTo(how.owner))
      .catch((error: unknown) => {
        this.world.warn(`the todos did not open: ${String(error)}`)
      })
    return this.opening
  }
  private async switchTo(owner: string | null): Promise<void> {
    this.channel?.close()
    this.channel = null
    this.disk?.close()
    this.disk = null
    this.records = null
    this.answers = null
    this.openedFor = undefined
    this.todos = []
    const channel = this.world.channel(`orden-todos:${owner ?? ''}`)
    const early = { heard: false }
    let loaded: TodoRecords | null = null
    if (channel) {
      channel.onmessage = () => {
        if (loaded) void loaded.load()
        else early.heard = true
      }
    }
    const disk = await this.world.openDisk(owner)
    const records = new TodoRecords(disk, this.device, () => this.world.now())
    await records.load()
    const carried = owner !== null && (await this.carry(records))
    if (this.owner !== owner) {
      channel?.close()
      disk.close()
      return
    }
    this.disk = disk
    this.records = records
    this.channel = channel
    records.hear(() => this.told())
    loaded = records
    if (early.heard) void records.load()
    if (carried) channel?.postMessage('changed')
    this.openedFor = owner
    this.told()
    if (this.server) void this.exchange()
  }
  private async carry(into: TodoRecords): Promise<boolean> {
    const local = await this.world.openDisk(null)
    try {
      const items: Kept[] = await local.items()
      if (!items.length) return false
      await into.adopt(items)
      await local.clear()
      return true
    } finally {
      local.close()
    }
  }
  private told(): void {
    const records = this.records
    this.board = boardOf(records?.fieldsOf(BOARD_ID) ?? null)
    this.todos = records
      ? records
          .entries()
          .map(({ id, fields }) => todoOf(id, fields))
          .filter((one): one is Todo => one !== null)
      : []
    for (const listener of [...this.listeners]) listener()
  }
  hear(listener: () => void): () => void {
    this.listeners.push(listener)
    return () => {
      const at = this.listeners.indexOf(listener)
      if (at !== -1) this.listeners.splice(at, 1)
    }
  }
  private async write(records: TodoRecords, changes: Parameters<TodoRecords['change']>[0]): Promise<Result<void>> {
    try {
      await records.change(changes)
    } catch (error) {
      this.world.warn(`the todos were not kept: ${String(error)}`)
      return missing('the todo was not kept')
    }
    this.channel?.postMessage('changed')
    if (this.server) {
      this.cancelSend()
      this.cancelSend = this.world.later(() => void this.exchange(), SEND_AFTER)
    }
    return ok(undefined)
  }
  async ready(): Promise<boolean> {
    return (await this.openRecords()) !== null
  }
  private async openRecords(): Promise<TodoRecords | null> {
    await this.opening
    return this.records
  }
  todo(id: string): Todo | null {
    return this.todos.find((one) => one.id === id) ?? null
  }
  private held(id: string): Todo | null {
    const fields = this.records?.fieldsOf(id)
    return fields ? todoOf(id, fields) : null
  }
  async add(patch: TodoPatch & { title: string }): Promise<Result<Todo>> {
    const records = await this.openRecords()
    if (!records) return missing('the todos are not open yet')
    const read = checked(patch, await tools())
    if (!read.ok) return read
    const id = newId()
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
    const fits = fitsOneChange(id, whole, this.device)
    if (!fits.ok) return fits
    const wrote = await this.write(records, [{ id, fields: whole }])
    if (!wrote.ok) return wrote
    const made = this.todo(id)
    return made ? ok(made) : missing('the todo was not kept')
  }
  async update(id: string, change: TodoChange, seen?: string | null): Promise<Result<Todo>> {
    await this.openRecords()
    const first = this.held(id)
    const saw = seen !== undefined ? seen : first ? occurrenceOf(first) : undefined
    const loaded = await tools()
    const records = this.records
    if (!records) return missing('the todos are not open yet')
    const was = this.held(id)
    if (!was) return missing(`no todo ${id}`)
    const read = checked(typeof change === 'function' ? change(was) : change, loaded, was)
    if (!read.ok) return read
    const patch = read.value
    const back = this.moved.find((one) => one.was.id === id)
    if (patch.done === false && !was.done && back) return this.moveBack(records, was, back)
    if (patch.done === true && !was.done && was.repeat !== null) {
      const day = occurrenceOf(was)
      if (saw !== undefined && saw !== day) return stale(otherOccurrence(day))
      const { doneCopyId, nextRepeat } = loaded[1]
      const today = dayOf(this.world.now())
      const next = nextRepeat({ repeat: was.repeat, start: was.start, deadline: was.deadline }, today)
      if (next) return this.moveOn(records, was, patch, { ...next, copy: doneCopyId(was, today) })
    }
    const fields = fieldsOf(patch)
    if (patch.done !== undefined && patch.done !== was.done) fields.doneAt = patch.done ? this.world.now() : null
    if (!Object.keys(fields).length) return ok(was)
    const fits = fitsOneChange(id, { ...records.fieldsOf(id), ...fields }, this.device)
    if (!fits.ok) return fits
    const wrote = await this.write(records, [{ id, fields }])
    if (!wrote.ok) return wrote
    const now = this.todo(id)
    return now ? ok(now) : missing(`no todo ${id}`)
  }
  private async moveOn(
    records: TodoRecords,
    was: Todo,
    patch: TodoPatch,
    next: { repeat: string; start: string | null; deadline: string | null; copy: string },
  ): Promise<Result<Todo>> {
    const now = this.world.now()
    const { title, description, labels, start, startTime, deadline, deadlineTime, priority, subtasks, order } = was
    const kept = fieldsOf({
      title,
      description,
      labels,
      start,
      startTime,
      deadline,
      deadlineTime,
      priority,
      subtasks,
      order,
      done: true,
      repeat: null,
    })
    const fields = fieldsOf({
      ...patch,
      ...timesWith({ start: next.start, deadline: next.deadline }, was),
      done: false,
      repeat: next.repeat,
      subtasks: subtasks.map((one) => ({ ...one, done: false })),
    })
    const before = records.fieldsOf(was.id)
    const wrote = await this.write(records, [
      { id: next.copy, fields: { ...kept, kind: KIND, created: now, doneAt: now, gone: false } },
      { id: was.id, fields },
    ])
    if (!wrote.ok) return wrote
    this.moved = [
      ...this.moved.filter((one) => one.was.id !== was.id),
      { was, copy: next.copy, before, after: { ...before, ...fields } },
    ]
    const moved = this.todo(was.id)
    return moved ? ok(moved) : missing(`no todo ${was.id}`)
  }
  private async moveBack(records: TodoRecords, was: Todo, back: Moved): Promise<Result<Todo>> {
    const now = records.fieldsOf(was.id)
    const subtasks = was.subtasks.map((one) => ({
      ...one,
      done: one.done || back.was.subtasks.some((old) => old.id === one.id && old.done),
    }))
    const next: InboxFields = { ...turned(now, back.after, back.before), ...fieldsOf({ subtasks }) }
    const wrote = await this.write(records, [
      { id: was.id, fields: Object.fromEntries(unlike(now, next).map((key) => [key, next[key] ?? null])) },
      { id: back.copy, fields: { gone: true } },
    ])
    if (!wrote.ok) return wrote
    this.moved = this.moved.filter((one) => one !== back)
    const shown = this.todo(was.id)
    return shown ? ok(shown) : missing(`no todo ${was.id}`)
  }
  async remove(id: string): Promise<Result<void>> {
    const records = await this.openRecords()
    if (!records) return missing('the todos are not open yet')
    if (!this.held(id)) return missing(`no todo ${id}`)
    return this.write(records, [{ id, fields: { gone: true } }])
  }
  async restore(id: string): Promise<Result<Todo>> {
    const records = await this.openRecords()
    if (!records) return missing('the todos are not open yet')
    if (records.fieldsOf(id)?.gone !== true) return missing(`no deleted todo ${id}`)
    const wrote = await this.write(records, [{ id, fields: { gone: false } }])
    if (!wrote.ok) return wrote
    const back = this.todo(id)
    return back ? ok(back) : missing(`no todo ${id}`)
  }
  async arrange(change: BoardChange): Promise<Result<Board>> {
    const records = await this.openRecords()
    if (!records) return missing('the todos are not open yet')
    const fields = boardFields(change, records.fieldsOf(BOARD_ID))
    const wrote = await this.write(records, [{ id: BOARD_ID, fields }])
    return wrote.ok ? ok(this.board) : wrote
  }
  exchange(): Promise<boolean> {
    if (this.exchanging) {
      this.again = true
      return this.exchanging
    }
    this.exchanging = this.exchanged().finally(() => {
      this.exchanging = null
      if (this.again) {
        this.again = false
        void this.exchange()
      }
    })
    return this.exchanging
  }
  private async exchanged(): Promise<boolean> {
    const server = this.server
    const records = this.records
    if (!server || !records || this.openedFor !== this.owner) return false
    try {
      const before = this.todos
      const answered = await records.exchange(server)
      if (records === this.records) {
        this.answers = answered
        if (this.todos !== before) this.channel?.postMessage('changed')
      }
      return answered
    } catch (error) {
      this.world.warn(`the todos did not reach the account: ${String(error)}`)
      return false
    }
  }
}
