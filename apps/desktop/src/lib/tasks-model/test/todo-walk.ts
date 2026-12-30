import { nextRepeat, tick } from '@orden/bases/occurrence'
import { readTask } from '@orden/markdown/task-line'
import { vi } from 'vitest'
import { after, pass } from '../../../../test/effects/settle'
import { Scheduler } from '../../todo-reminders/src/api'
import {
  BY_HAND,
  NO_LIST,
  columnsOf,
  type Grouping,
  GROUPINGS,
  momentOf,
  type Moments,
  movedColumns,
  movedPatch,
  occurrenceOf,
  placedBetween,
  type Reminder,
  sortedTodos,
  type StoreWorld,
  type Todo,
  type TodoPatch,
  type TodoServer,
  TodoStore,
} from '../src/api'
import { MemoryTodoDisk, MemoryTodoServer, storeOn } from './fakes'
import { movedOn } from './walk-calendar'
import { type Came, type Text, TEXTS, Words } from './walk-words'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const ZONES = [
  'Europe/Zurich',
  'America/New_York',
  'Asia/Tokyo',
  'America/Santiago',
  'Australia/Lord_Howe',
  'Africa/Cairo',
]
const BEGINS = [
  '2026-10-22T08:00:00Z',
  '2026-10-29T18:00:00Z',
  '2026-12-29T10:00:00Z',
  '2027-01-29T07:00:00Z',
  '2027-03-11T12:00:00Z',
  '2027-03-26T09:00:00Z',
  '2028-02-26T20:00:00Z',
]
const RULES = [
  'every day',
  'every 3 days',
  'every weekday',
  'every week',
  'every 2 weeks on Monday, Thursday',
  'every month on the 31st',
  'every month',
  'every month on the last',
  'every month on the last Friday',
  'every year',
  'every February 29',
  'every! 10 days',
  'every month when done',
  'every week for 3 times',
  'every day until March 2, 2028',
]
const WHEN_DONE = /when done|every!/
const CLOCKS = [null, null, '09:00', '00:30', '02:30', '23:45', '16:05']
const LABELS = ['home', 'work', 'far away']

function diced(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const below = (most: number) => Math.floor(next() * most)
  return { below, pick: <T>(all: readonly T[]): T => all[below(all.length)] as T }
}
type Dice = ReturnType<typeof diced>
type TodoDisk = Awaited<ReturnType<StoreWorld['openDisk']>>
const clock = () => Number(vi.getMockedSystemTime())
const hops = (many: number) =>
  Array.from({ length: many }).reduce<Promise<void>>((last) => last.then(() => undefined), Promise.resolve())
const shownText = (todos: readonly Todo[]) => JSON.stringify([...todos].sort((a, b) => (a.id < b.id ? -1 : 1)))

function unlikeText(one: readonly Todo[], other: readonly Todo[]): string {
  const [a, b] = [one, other].map((all) => new Map(all.map((todo) => [todo.id, todo])))
  return [...new Set([...one, ...other].map(({ id }) => id))]
    .flatMap((id) => {
      const [here, there] = [a?.get(id), b?.get(id)]
      if (!here || !there) return [`${id} is ${here ? 'here' : 'there'} only`]
      return (Object.keys(here) as (keyof Todo)[])
        .filter((key) => JSON.stringify(here[key]) !== JSON.stringify(there[key]))
        .map((key) => `${id} ${key} ${JSON.stringify(here[key])} and ${JSON.stringify(there[key])}`)
    })
    .join(', ')
}
class Life {
  alive = true
  store: TodoStore
  scheduler: Scheduler
  wake = () => Promise.resolve()
  end: () => void = () => undefined
  readonly ended = new Promise<void>((done) => (this.end = done))
  constructor(
    readonly device: Device,
    readonly rings: boolean,
  ) {
    this.store = new TodoStore({
      started: () => Promise.resolve(),
      openDisk: (owner) => Promise.resolve(owner === null ? new MemoryTodoDisk() : this.disk()),
      now: () => device.here(),
    })
    this.scheduler = new Scheduler({
      todos: () => {
        device.here()
        return this.store.openedFor === undefined ? null : this.store.todos
      },
      before: () => 0,
      now: () => device.here(),
      set: () => device.moments,
      keep: (set) => (device.moments = set),
      hand: (plan) => Promise.resolve(device.takes(plan)),
      show: (one) => device.rang(one, 'app'),
      later: (run, ms) => after(ms, () => this.alive && run()),
    })
  }
  private disk(): TodoDisk {
    const { device } = this
    const { dice } = device.walk
    const late = async <T>(run: () => Promise<T>): Promise<T> => {
      await hops(dice.below(12))
      if (!this.alive) return new Promise<never>(() => undefined)
      const said = await run()
      await hops(dice.below(12))
      return said
    }
    const written = <T>(run: () => Promise<T>): Promise<T> => {
      if (!device.full) return run()
      device.trouble()
      return Promise.reject(new Error('the disk is full'))
    }
    return {
      items: () => late(() => device.disk.items()),
      put: (...sent) => late(() => written(() => device.disk.put(...sent))),
      sending: () => late(() => written(() => device.disk.sending())),
      alone: (work) => device.alone(this, work),
      cursor: () => late(() => device.disk.cursor()),
      drop: (items) => late(() => device.disk.drop(items)),
      follow: (read) => {
        const following = device.disk.follow(read, (look) => {
          for (let times = this.rings ? 1 + dice.below(2) : dice.below(3); times > 0; times -= 1)
            after(dice.below(10), () => {
              look()
              after(5, () => device.look(this))
            })
        })
        this.wake = () => following.look().catch(() => undefined)
        return following
      },
      close: () => undefined,
    }
  }
}
class Device {
  readonly disk = new MemoryTodoDisk()
  readonly lives: Life[] = []
  online = true
  full = false
  zone: string
  moments: Moments = {}
  private troubles = 0
  private turn: Promise<void> = Promise.resolve()
  private readonly sent = new Map<string, number>()
  private plan: readonly Reminder[] = []
  readonly heard: { key: string; now: number; travels: number }[] = []
  travels = 0
  constructor(
    readonly walk: Walk,
    readonly name: string,
    readonly system: boolean,
  ) {
    this.zone = walk.dice.pick(ZONES)
  }
  here(): number {
    vi.stubEnv('TZ', this.zone)
    return clock()
  }
  today(): string {
    this.here()
    return momentOf().slice(0, 10)
  }
  private reached(): void {
    if (!this.online) throw new Error('offline')
  }
  alone<T>(life: Life, work: () => Promise<T>): Promise<T> {
    const mine = this.turn.then(() => (life.alive ? work() : new Promise<never>(() => undefined)))
    const done = mine.then(
      () => undefined,
      () => undefined,
    )
    this.turn = this.turn.then(() => Promise.race([done, life.ended]))
    return mine
  }
  trouble(): void {
    this.troubles += 1
  }
  private sends(life: Life, changes: Parameters<TodoServer['push']>[0]): void {
    for (const { id, stamps } of changes) {
      for (const key of TEXTS.filter((one) => stamps[one] !== undefined)) {
        const what = `${id} ${key} ${String(stamps[key])}`
        const before = this.sent.get(what)
        this.sent.set(what, life.alive ? this.troubles : -1)
        if (before === undefined) continue
        this.walk.words.sentAgain(id, key)
        if (life.alive && before === this.troubles)
          this.walk.wrong(`${this.name} sent ${what} again, though it was answered`)
      }
    }
  }
  private server(life: Life): TodoServer {
    const { walk } = this
    const real = walk.server.forUser('me')
    const over = async <T>(run: () => Promise<T>): Promise<T> => {
      await walk.wait(walk.dice.below(900))
      this.reached()
      const said = await run()
      await walk.wait(walk.dice.below(900))
      if (!this.online || !life.alive || walk.dice.below(12) === 0) {
        this.trouble()
        throw new Error('the answer was lost')
      }
      after(5, () => {
        for (const life of this.lives) this.look(life)
      })
      return said
    }
    return {
      pull: (since) => over(() => real.pull(since)),
      push: (changes) =>
        over(() => {
          this.sends(life, changes)
          return real.push(changes)
        }),
    }
  }
  async open(): Promise<Life> {
    const life = new Life(
      this,
      this.lives.every((one) => !one.rings),
    )
    this.lives.push(life)
    await life.store.opened({ owner: 'me', server: this.server(life) })
    this.look(life)
    return life
  }
  look(life: Life): void {
    if (life.rings && life.alive) life.scheduler.changed()
  }
  kill(life: Life): void {
    life.alive = false
    life.end()
    this.trouble()
    life.scheduler.stop()
    this.lives.splice(this.lives.indexOf(life), 1)
  }
  takes(plan: readonly Reminder[]): boolean {
    if (!this.system) return false
    const now = clock()
    this.plan = plan.filter((one) => one.at > now)
    return true
  }
  rang(one: Reminder, by: string): void {
    const now = clock()
    this.walk.say(`${this.name} rings ${one.key} "${one.body}" by the ${by}`)
    if (one.at > now) this.walk.wrong(`${this.name} rang ${one.key} early`)
    const before = this.heard.find(
      (other) => other.key === one.key && other.now >= one.at && this.travels < other.travels + 2,
    )
    if (before) this.walk.wrong(`${this.name} rang ${one.key} twice, first at ${new Date(before.now).toISOString()}`)
    this.heard.push({ key: one.key, now, travels: this.travels })
  }
  ringSystem(): void {
    const due = this.plan.filter((one) => one.at <= clock())
    this.plan = this.plan.filter((one) => !due.includes(one))
    for (const one of due) this.rang(one, 'system')
  }
  planned(): number[] {
    return this.plan.map((one) => one.at)
  }
  coming(): { key: string; at: number }[] {
    const life = this.lives.find((one) => one.rings)
    if (!life) return []
    this.here()
    return life.store.todos.flatMap((todo) => {
      const day = occurrenceOf(todo)
      if (todo.done || day === null) return []
      const time = todo.deadline === null ? todo.startTime : todo.deadlineTime
      const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
      const [hour = 9, minute = 0] = time?.split(':').map(Number) ?? []
      return [{ key: `${todo.id} ${day} ${time ?? ''}`, at: new Date(year, month - 1, date, hour, minute).getTime() }]
    })
  }
}
type Said = Record<string, readonly (keyof Todo)[]>
const MOVED = ['start', 'deadline', 'repeat'] as const
const MOVES = [...MOVED, 'done', 'subtasks'] as const
const namedBy = (was: Todo, patch: TodoPatch): Said => {
  const times = (['start', 'deadline'] as const).flatMap((day) =>
    patch[day] === null || (patch[day] !== undefined && was[day] === null) ? [`${day}Time` as const] : [],
  )
  return { [was.id]: [...(Object.keys(patch) as (keyof Todo)[]), ...times] }
}
interface Tick {
  id: string
  day: string | null
  whole: boolean
}
async function onDisk({ disk }: Device): Promise<readonly Todo[]> {
  const read = new MemoryTodoDisk()
  read.items = () => disk.items()
  const store = storeOn(read)
  await store.opened({ owner: null, server: null })
  return store.todos
}
class Walk {
  readonly server = new MemoryTodoServer()
  readonly dice: Dice
  readonly devices: Device[]
  readonly log: string[] = []
  readonly words = new Words()
  private readonly bad: string[] = []
  private readonly written = new Map<string, { value: string; by: string; day: string }>()
  private readonly ticks = new Map<string, Tick>()
  private readonly everDone = new Set<string>()
  private made = 0
  private came: Came = 'kept'
  constructor(seed: number) {
    this.dice = diced(seed)
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse(this.dice.pick(BEGINS)) + this.dice.below(DAY))
    this.devices = ['laptop', 'phone'].map((name) => new Device(this, name, this.dice.below(2) === 0))
  }
  say(what: string): void {
    this.log.push(`${new Date(clock()).toISOString()} ${what}`)
  }
  wrong(what: string): void {
    this.say(`WRONG: ${what}`)
    this.bad.push(what)
  }
  wait(ms: number): Promise<void> {
    return new Promise((done) => after(ms, done))
  }
  private look(): void {
    if (this.bad.length) throw new Error(this.bad.join('; '))
  }
  private lookAll(): void {
    for (const device of this.devices) for (const life of device.lives) device.look(life)
  }
  async pass(ms: number): Promise<void> {
    const end = clock() + ms
    while (clock() < end) {
      this.lookAll()
      await pass(Math.min(500, end - clock()))
      const now = clock()
      const next = this.devices.flatMap((one) => [...one.planned(), ...one.coming().map(({ at }) => at)])
      const soonest = Math.min(end, ...next.filter((at) => at > now))
      await pass(Math.max(0, soonest - 1 - now))
      const expected = this.devices.map((device) => device.coming().filter((one) => one.at === soonest))
      await pass(soonest - clock())
      for (const device of this.devices) device.ringSystem()
      await pass(Math.min(500, Math.max(0, end - clock())))
      if (clock() < soonest) continue
      this.devices.forEach((device, at) => {
        const still = new Set(device.coming().map((one) => one.key))
        for (const { key } of expected[at] ?? []) {
          if (still.has(key) && !device.heard.some((one) => one.key === key && one.now >= soonest)) {
            this.wrong(`${device.name} did not ring ${key}`)
          }
        }
      })
      this.look()
    }
  }
  private note(
    device: Device,
    before: readonly (readonly Todo[])[],
    after: readonly Todo[],
    said: Said = {},
    ticks = false,
  ) {
    const [was, held] = before.map((all) => new Map(all.map((one) => [one.id, one])))
    const now = new Map(after.map((one) => [one.id, one]))
    for (const id of new Set([...before.flat(), ...after].map((one) => one.id))) {
      const [old, kept, fresh] = [was?.get(id), held?.get(id), now.get(id)]
      if ((!old !== !fresh && !kept !== !fresh) || said[id]?.includes('id'))
        this.written.set(`${id} gone`, { value: String(!fresh), by: device.name, day: '' })
      if (!fresh) continue
      const day = ticks ? `${id}-${occurrenceOf(fresh) ?? ''}` : ''
      for (const key of Object.keys(fresh) as (keyof Todo)[]) {
        if (TEXTS.some((one) => one === key)) continue
        const value = JSON.stringify(fresh[key])
        const unlike = [old, kept].every((one) => JSON.stringify(one?.[key]) !== value)
        if (said[id]?.includes(key) || (unlike && !(said[id] && !old)))
          this.written.set(`${id} ${key}`, { value, by: device.name, day })
      }
    }
  }
  private unsaid(about: string[]): void {
    for (const [key, one] of this.ticks) if (about.some((id) => id.startsWith(one.id))) this.ticks.delete(key)
    for (const key of this.written.keys())
      if (key.startsWith('board') || about.some((id) => key.startsWith(id))) this.written.delete(key)
  }
  private async act<T extends { ok: boolean }>(
    device: Device,
    life: Life,
    what: string,
    run: () => Promise<T>,
    names: Said,
  ): Promise<T | null> {
    await pass(0)
    device.here()
    const disk = await onDisk(device)
    const before = life.store.todos
    this.say(`${device.name} ${what}`)
    const alone = device.lives.length === 1
    const about = Object.keys(names)
    const dies = this.dice.below(40) === 0
    if (this.dice.below(60) === 0) device.full = true
    this.came = dies ? 'unknown' : 'kept'
    const asked = run()
    if (dies) {
      void asked.catch(() => undefined)
      await hops(this.dice.below(60))
      device.kill(life)
      device.full = false
      this.say(`${device.name} dies on the way`)
      const back = await device.open()
      const touched = (todos: readonly Todo[]) => todos.filter((one) => about.includes(one.id))
      const now = touched(back.store.todos)
      if (![before, life.store.todos].some((all) => shownText(touched(all)) === shownText(now)) && alone) {
        this.wrong(
          `${device.name} came back half written: from before ${unlikeText(touched(before), now)}; from after ${unlikeText(touched(life.store.todos), now)}`,
        )
      }
      this.unsaid(about)
      return null
    }
    const said = await asked
    if (!said.ok) {
      const missing = JSON.stringify(said).includes('"kind":"missing"')
      this.came = missing ? 'unknown' : 'refused'
      if (missing) this.unsaid(about)
      const refused = device.full
      device.full = false
      this.say(`${device.name} is refused${refused ? ', the disk is full' : ''}: ${JSON.stringify(said)}`)
      const kept = await onDisk(device)
      const shows = life.store.todos
      const [was, held, now] = [before, kept, shows].map((all) => new Map(all.map((one) => [one.id, shownText([one])])))
      const odd = [...before, ...kept, ...shows].find(
        ({ id }) => now?.get(id) !== was?.get(id) && now?.get(id) !== held?.get(id),
      )
      if (odd) this.wrong(`${device.name} shows ${odd.id} as refused, not as it was or as the disk has it`)
      return null
    }
    device.full = false
    this.note(device, [before, disk], life.store.todos, names, what.startsWith('ticks'))
    device.look(life)
    return said
  }
  private day(device: Device): string {
    const near = [-400, -3, -1, 0, 0, 1, 1, 2, 5, 9, 30][this.dice.below(11)] ?? 0
    return new Date(Date.parse(`${device.today()}T00:00:00Z`) + near * DAY).toISOString().slice(0, 10)
  }
  private times(device: Device): TodoPatch {
    const start = this.dice.below(3) ? null : this.day(device)
    const deadline = this.dice.below(4) ? this.day(device) : null
    return {
      start,
      deadline,
      ...(start && { startTime: this.dice.pick(CLOCKS) }),
      ...(deadline && { deadlineTime: this.dice.pick(CLOCKS) }),
    }
  }
  private subtasks(): { id: string; title: string; done: boolean }[] {
    return Array.from({ length: this.dice.below(3) }, () => ({
      id: `s${String(++this.made)}`,
      title: `part ${String(this.made)}`,
      done: this.dice.below(2) === 0,
    }))
  }
  private async agreed(): Promise<Set<string>> {
    const stands = new Map<string, string>()
    const disputed = new Set<string>()
    for (const device of this.devices) {
      for (const { id, fields } of await device.disk.items()) {
        const text = JSON.stringify(Object.entries(fields).sort())
        if ((stands.get(id) ?? text) !== text) disputed.add(id)
        stands.set(id, text)
      }
    }
    return new Set([...stands.keys()].filter((id) => !disputed.has(id)))
  }
  private async tick(device: Device, life: Life, was: Todo): Promise<void> {
    const today = device.today()
    const over = was.repeat === null ? null : movedOn({ ...was, repeat: was.repeat }, today)
    const others = life.store.todos.filter((one) => one.id !== was.id)
    const day = occurrenceOf(was)
    const copy = `${was.id}-${day ?? today}`
    if (over) this.everDone.add(copy)
    const copied = (await device.disk.items()).find((one) => one.id === copy)
    const agreed = await this.agreed()
    const held = copied ? (copied.fields.gone === true ? 'gone' : 'there') : 'none'
    const said = await this.act(
      device,
      life,
      `ticks ${was.id} "${was.title}" on ${String(day)}`,
      () => life.store.change(BY_HAND, was.id, { done: true }, day),
      over
        ? {
            [was.id]: [
              ...MOVES,
              ...(was.start && over.start ? [] : ['startTime' as const]),
              ...(was.deadline && over.deadline ? [] : ['deadlineTime' as const]),
            ],
            [copy]: Object.keys(was) as (keyof Todo)[],
          }
        : { [was.id]: ['done'] },
    )
    if (over && this.came !== 'refused') this.words.copied(copy, was, held, this.came === 'kept')
    if (!said) return
    const now = life.store.todo(was.id)
    if (!now) return
    const copies = life.store.todos.filter((one) => one.id.startsWith(`${was.id}-`) && one.done)
    if (now.done || (occurrenceOf(now) !== day && !WHEN_DONE.test(was.repeat ?? ''))) {
      this.ticks.set(`${was.id} ${String(day)}`, { id: was.id, day, whole: !over })
    }
    if (over) {
      for (const [key, one] of this.ticks) if (one.id === was.id && one.whole) this.ticks.delete(key)
      if (now.done || now.start !== over.start || now.deadline !== over.deadline) {
        this.wrong(
          `${was.id} ${was.repeat ?? ''} went from ${JSON.stringify([was.start, was.deadline])} on ${today} to ${JSON.stringify([now.done, now.start, now.deadline])}, the calendar says ${JSON.stringify(over)}`,
        )
      }
      if (now.startTime !== (now.start && was.startTime) || now.deadlineTime !== (now.deadline && was.deadlineTime)) {
        this.wrong(`${was.id} lost its time`)
      }
      if (
        !copies.some(
          (one) =>
            (held === 'there' || one.title === was.title) && one.deadline === was.deadline && one.start === was.start,
        )
      ) {
        this.wrong(`${was.id} left no done copy of ${String(day)}`)
      }
    } else {
      if (!now.done) this.wrong(`${was.id} is not done`)
      if (shownText(life.store.todos.filter((one) => one.id !== was.id)) !== shownText(others))
        this.wrong(`${was.id} made a copy`)
    }
    this.sameInNote(was, today, now)
    if (this.dice.below(3)) return
    const between = this.dice.below(3) === 0
    if (between) await this.pass(this.dice.below(5000))
    if (!life.alive) return
    const same = agreed.has(was.id) && shownText([life.store.todo(was.id) ?? now]) === shownText([now])
    const undone = await this.act(
      device,
      life,
      `takes back the tick of ${was.id}`,
      () => life.store.change(BY_HAND, was.id, { done: false }),
      { [was.id]: ['done'] },
    )
    if (over) this.ticks.delete(`${was.id} ${String(day)}`)
    else this.forget(was.id)
    this.forget(copy)
    const back = life.store.todo(was.id)
    if (!undone || !back) return
    if (same && shownText([back]) !== shownText([was])) {
      this.wrong(`undo is not what it was: ${unlikeText([back], [was])}`)
    }
    if (over && MOVED.some((key) => back[key] !== was[key])) {
      this.wrong(`undo left the date: ${unlikeText([back], [was])}`)
    }
    const [had, has] = [others, life.store.todos].map((all) => all.filter((one) => one.id !== was.id))
    if (!between && had && has && shownText(had) !== shownText(has)) {
      this.wrong(`undo of ${was.id} changed another todo: ${unlikeText(had, has)}`)
    }
  }
  private sameInNote(was: Todo, today: string, now: Todo): void {
    if (was.repeat === null || (was.start === null && was.deadline === null)) return
    const words = [
      '- [ ] one',
      ...(was.deadline ? [`[deadline:: ${was.deadline}]`] : []),
      `[repeat:: ${was.repeat}]`,
      ...(was.start ? [`[start:: ${was.start}]`] : []),
    ].join(' ')
    const [edit] = tick(words, 0, today)
    const line = readTask(edit?.insert.split('\n')[0] ?? '')
    const next = nextRepeat({ ...was, repeat: was.repeat }, today)
    const noted = next && line && [line.start ?? null, line.deadline ?? null, line.recurrence]
    if (next && JSON.stringify(noted) !== JSON.stringify([now.start, now.deadline, now.repeat])) {
      this.wrong(`the same todo in a note goes to ${JSON.stringify(noted)} from ${words}`)
    }
  }
  private async drag(device: Device, life: Life): Promise<void> {
    const grouping = this.dice.pick(GROUPINGS)
    device.here()
    const now = momentOf()
    const columns = columnsOf(
      life.store.todos.filter((one) => !one.done),
      grouping,
      now,
    )
    const full = columns.filter((one) => one.todos.length)
    if (!full.length) return
    const from = this.dice.pick(full)
    const to = this.dice.pick(columns.filter((one) => one.takes))
    const todo = this.dice.pick(from.todos)
    if (this.dice.below(5) === 0) {
      const keys = columns.map((one) => one.key)
      const next = movedColumns(
        life.store.todos,
        grouping,
        now,
        life.store.board.columns[grouping],
        keys,
        from.key,
        this.dice.below(4),
      )
      const said = await this.act(
        device,
        life,
        `moves the column ${from.name}`,
        () => life.store.arrange({ columns: { [grouping]: next } }),
        {},
      )
      if (said) this.written.set(`board ${grouping}`, { value: JSON.stringify(next), by: device.name, day: '' })
      return
    }
    const patch = movedPatch(todo, grouping, from.key, to.key, now) ?? {}
    const said = await this.act(
      device,
      life,
      `drags ${todo.id} from ${from.name} to ${to.name}`,
      () => life.store.change(BY_HAND, todo.id, (held) => movedPatch(held, grouping, from.key, to.key, now) ?? {}),
      namedBy(todo, patch),
    )
    if ('deadline' in patch) this.forget(todo.id)
    if (!said) return
    const held = columnsOf(life.store.todos, grouping, now).filter((one) => one.todos.some(({ id }) => id === todo.id))
    if (!held.some((one) => one.key === to.key)) this.wrong(`${todo.id} is not in ${to.name} after the drag`)
  }
  private async type(device: Device, life: Life, { id }: Todo, key: Text, to?: string): Promise<void> {
    const typed: [string, string][] = []
    const change = (held: Todo): TodoPatch => {
      const now = to ?? this.words.edited(this.dice, key, held[key])
      typed.push([held[key], now])
      this.say(`${device.name} types ${JSON.stringify([held[key], now])}`)
      return { [key]: now }
    }
    const run = () => life.store.change(BY_HAND, id, change)
    await this.act(device, life, `edits the ${key} of ${id}`, run, { [id]: [] })
    const [first] = typed
    if (!first) return
    this.words.wrote(id, key, ...first, this.came)
    if (to !== undefined || this.came !== 'kept' || this.dice.below(2)) return
    const undone: boolean[] = []
    const undo = (held: Todo): TodoPatch => {
      undone.push(held[key] === first[1])
      return undone[0] ? { [key]: first[0] } : {}
    }
    await this.act(device, life, `takes back the ${key} of ${id}`, () => life.store.change(BY_HAND, id, undo), {
      [id]: [],
    })
    if (undone[0]) this.words.back(id, key, first[1], first[0], this.came)
    const other = this.devices.find((one) => one !== device && one.lives.length)
    const its = other?.lives[0]
    const there = its?.store.todo(id)
    if (key === 'description' && other && its && there) await this.type(other, its, there, key, '')
  }
  private async tickAgain(device: Device, life: Life, todo: Todo, copy: Todo): Promise<void> {
    await this.type(device, life, copy, this.dice.below(3) ? 'description' : 'title')
    if (life.alive && this.dice.below(2))
      await this.type(device, life, todo, this.dice.below(2) ? 'description' : 'title')
    if (!life.alive) return
    const { start, deadline } = copy
    const said = await this.act(
      device,
      life,
      `sets ${todo.id} back to ${JSON.stringify([start, deadline])}`,
      () => life.store.change(BY_HAND, todo.id, { start, deadline }),
      namedBy(todo, { start, deadline }),
    )
    this.forget(todo.id)
    const now = life.store.todo(todo.id)
    if (said && now && !now.done) await this.tick(device, life, now)
  }
  private async edit(device: Device, life: Life, todo: Todo): Promise<void> {
    const copies = life.store.todos.filter((one) => one.done && one.id.startsWith(`${todo.id}-`))
    if (todo.repeat !== null && copies.length && this.dice.below(3) === 0)
      return this.tickAgain(device, life, todo, this.dice.pick(copies))
    if (this.dice.below(3) === 0) return this.type(device, life, todo, this.dice.below(3) ? 'description' : 'title')
    const kinds: (() => TodoPatch)[] = [
      () => ({ labels: LABELS.filter(() => this.dice.below(2) === 0) }),
      () => ({ priority: this.dice.below(4) as Todo['priority'] }),
      () => this.times(device),
      () => ({ subtasks: [...todo.subtasks, ...this.subtasks()] }),
      () => ({ subtasks: todo.subtasks.map((one) => ({ ...one, done: this.dice.below(2) === 0 })) }),
      () => ({ repeat: this.dice.below(3) ? this.dice.pick(RULES) : null }),
      () => {
        const list = sortedTodos(life.store.todos, 'manual')
        const at = this.dice.below(list.length + 1)
        return { order: placedBetween(list[at - 1], list[at]) }
      },
    ]
    const patch = this.dice.pick(kinds)()
    await this.act(
      device,
      life,
      `changes ${todo.id}: ${JSON.stringify(patch)}`,
      () => life.store.change(BY_HAND, todo.id, patch),
      namedBy(todo, patch),
    )
    if ('start' in patch || 'repeat' in patch) this.forget(todo.id)
  }
  private forget(id: string): void {
    for (const [key, one] of this.ticks) if (one.id === id) this.ticks.delete(key)
  }
  private async remove(device: Device, life: Life, todo: Todo): Promise<void> {
    const before = life.store.todos
    if (!(await this.act(device, life, `deletes ${todo.id}`, () => life.store.remove(todo.id), { [todo.id]: [] })))
      return
    if (life.store.todo(todo.id)) this.wrong(`${todo.id} is still there`)
    for (const [key, one] of this.ticks) if (todo.id === `${one.id}-${String(one.day)}`) this.ticks.delete(key)
    if (this.dice.below(2)) return
    const back = await this.act(
      device,
      life,
      `takes back the delete of ${todo.id}`,
      () => life.store.restore(todo.id),
      { [todo.id]: [] },
    )
    if (back && shownText(life.store.todos) !== shownText(before))
      this.wrong(`undo of the delete of ${todo.id} is not what it was: ${unlikeText(life.store.todos, before)}`)
  }
  private async step(): Promise<void> {
    const device = this.dice.pick(this.devices)
    const life = device.lives.length ? this.dice.pick(device.lives) : null
    if (!life) {
      this.say(`${device.name} opens in ${device.zone}`)
      await device.open()
      return
    }
    await life.wake()
    const todos = life.store.todos
    const open = todos.filter((one) => !one.done)
    const turn = this.dice.below(100)
    if (!todos.length || turn < 16) {
      const fields = {
        title: `todo ${this.words.fresh()}`,
        ...this.times(device),
        subtasks: this.subtasks(),
        labels: LABELS.filter(() => this.dice.below(3) === 0),
        repeat: this.dice.below(3) ? this.dice.pick(RULES) : null,
      }
      const said = await this.act(
        device,
        life,
        `adds ${JSON.stringify(fields)}`,
        () => life.store.add(NO_LIST, fields),
        {},
      )
      if (said?.ok) {
        const { id, title } = (said as unknown as { value: Todo }).value
        this.words.wrote(id, 'title', '', title, 'kept')
        this.say(`it is ${id}`)
      } else this.words.unsure(fields.title)
    } else if (turn < 42 && open.length) await this.tick(device, life, this.dice.pick(open))
    else if (turn < 45) {
      const done = todos.filter((one) => one.done)
      if (!done.length) return
      const one = this.dice.pick(done)
      const said = await this.act(
        device,
        life,
        `unticks ${one.id}`,
        () => life.store.change(BY_HAND, one.id, { done: false }),
        {
          [one.id]: ['done'],
        },
      )
      if (said) {
        this.forget(one.id)
        for (const [key, tick] of this.ticks) if (one.id.startsWith(`${tick.id}-`)) this.ticks.delete(key)
      }
    } else if (turn < 65) await this.edit(device, life, this.dice.pick(todos))
    else if (turn < 74) await this.drag(device, life)
    else if (turn < 80) await this.remove(device, life, this.dice.pick(todos))
    else if (turn < 86) {
      device.online = !device.online
      this.say(`${device.name} is ${device.online ? 'online' : 'offline'}`)
    } else if (turn < 90) {
      device.zone = this.dice.pick(ZONES)
      device.travels += 1
      this.say(`${device.name} travels to ${device.zone}`)
    } else if (turn < 94) {
      this.say(`${device.name} closes`)
      device.kill(life)
    } else if (turn < 97 && device.lives.length < 2) {
      this.say(`${device.name} opens another window`)
      await device.open()
    } else void life.store.exchange()
  }
  async run(steps: number): Promise<void> {
    for (const device of this.devices) {
      this.say(`${device.name} opens in ${device.zone}, ${device.system ? 'the system rings' : 'the app rings'}`)
      await device.open()
    }
    for (let at = 0; at < steps; at += 1) {
      await this.step()
      this.look()
      await this.pass(20 + this.dice.below([5, 400, 6000, 6000, HOUR, 9 * HOUR, 30 * HOUR][this.dice.below(7)] ?? 5))
    }
    await this.end()
  }
  private async end(): Promise<void> {
    this.say('the end')
    for (const device of this.devices) {
      device.online = true
      if (!device.lives.length) await device.open()
    }
    for (let round = 0; round < 12; round += 1) {
      for (const device of this.devices) for (const life of device.lives) void life.store.exchange()
      await this.pass(8000)
    }
    for (const device of this.devices) for (const life of device.lives) await life.wake()
    const shown = this.devices.flatMap((device) => device.lives.map((life) => ({ device, life })))
    const [first] = shown
    if (!first) return
    for (const { device, life } of shown) {
      if (shownText(life.store.todos) !== shownText(first.life.store.todos)) {
        this.wrong(
          `${device.name} and ${first.device.name} differ: ${unlikeText(life.store.todos, first.life.store.todos)}`,
        )
      }
      if (JSON.stringify(life.store.board) !== JSON.stringify(first.life.store.board)) this.wrong('the boards differ')
    }
    const { store } = first.life
    const last = new Map(store.todos.map((one) => [one.id, one]))
    for (const [what, { value, by, day }] of this.written) {
      const [id = '', key = ''] = what.split(' ')
      const held = last.get(id)
      if (MOVED.some((one) => one === key) && this.everDone.has(day)) continue
      if (key === 'created' && this.everDone.has(id)) continue
      if (held?.done && ['done', 'doneAt'].includes(key)) {
        const byHand = MOVED.some((one) => this.written.get(`${id} ${one}`)?.day === '')
        const stood = byHand ? this.written.get(`${id} done`)?.day : `${id}-${String(occurrenceOf(held))}`
        if (this.everDone.has(stood ?? '')) continue
      }
      if (id === 'board') {
        const now = JSON.stringify(store.board.columns[key as Grouping])
        if (now !== value) this.wrong(`the board has ${now} for ${key}, ${by} left ${value}`)
      } else if (key === 'gone') {
        if (String(!held) !== value) this.wrong(`${id} is ${held ? 'there' : 'gone'}, ${by} said gone is ${value} last`)
      } else if (held && (key !== 'doneAt' || held.done) && JSON.stringify(held[key as keyof Todo]) !== value) {
        this.wrong(`${id} has ${key} ${JSON.stringify(held[key as keyof Todo])}, ${by} left ${value} last`)
      }
    }
    for (const [id, texts] of last) for (const what of this.words.wrong(id, texts)) this.wrong(what)
    for (const { id, day } of this.ticks.values()) {
      const todo = last.get(id)
      if (todo && !todo.done && !WHEN_DONE.test(todo.repeat ?? '') && occurrenceOf(todo) === day) {
        this.wrong(`${id} was ticked on ${String(day)} and is open there again`)
      }
    }
    this.look()
  }
}
export async function walked(seed: number, steps: number): Promise<void> {
  const walk = new Walk(seed)
  try {
    await walk.run(steps)
  } catch (error) {
    throw new Error(`seed ${String(seed)}: ${String(error)}\n${walk.log.join('\n')}`, { cause: error })
  } finally {
    for (const device of walk.devices) for (const life of [...device.lives]) device.kill(life)
    vi.useRealTimers()
    vi.unstubAllEnvs()
  }
}
