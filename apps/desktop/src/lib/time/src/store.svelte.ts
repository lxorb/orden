import { ACCENTS } from '../../theme/src/api'
import { unawaited } from '@orden/contracts'
import { log, whenQuiet } from '../../platform/src/api'
import { lastUsedOf } from './counted'
import { openTimeDisk, type TimeDisk } from './disk'
import { exchange, type TimeServer } from './exchange'
import { type Heard, Ledger, type Row } from './ledger'
import {
  type Activity,
  activityName,
  activityOf,
  activityValue,
  type Goal,
  goalId,
  goalOf,
  goalValue,
  iconOf,
  type Lane,
  type Per,
  recordingOf,
  type Rule,
  ruleOf,
  ruleValue,
  type Span,
  spanOf,
  spanValue,
} from './records'
import { MINUTE } from './days'
import { KEEP_MINUTES, type Minute } from './minutes'
import { KeptMinutes } from './minutes-kept'
import type { Write } from './schedule'
import type { TimeRecord } from './written'

const CURSOR = 'cursor'
const STEPS_KEPT = 50
export interface Step {
  readonly before: readonly (readonly [string, Span | null])[]
  readonly after: readonly (readonly [string, Span | null])[]
}
const SEND_AFTER = 1500
const TRACKING = 'tracking'
const REMINDERS = 'reminders'
const KINDS = ['activity', 'span', 'rule', 'goal', 'pref']
export interface Opening {
  owner: string | null
  server: TimeServer | null
  device: string
}
type SpanFields = Partial<Omit<Span, 'id'>>
const heardOf = (value: unknown): value is Heard => {
  if (typeof value !== 'object' || value === null) return false
  const { kind, id, value: held, at } = value as Record<string, unknown>
  return (
    typeof kind === 'string' &&
    typeof id === 'string' &&
    typeof at === 'number' &&
    (held === null || (typeof held === 'object' && !Array.isArray(held)))
  )
}
const byStart = (one: Span, other: Span) => one.start - other.start || one.id.localeCompare(other.id)
const byOrder = (one: Activity, other: Activity) => one.order - other.order || one.name.localeCompare(other.name)
export class TimeStore {
  activities = $state.raw<Activity[]>([])
  spans = $state.raw<Span[]>([])
  rules = $state.raw<Rule[]>([])
  recording = $state(true)
  goals = $state.raw<Goal[]>([])
  reminding = $state(true)
  ready = $state(false)
  kept = $state<boolean | null>(null)
  readonly running = $derived(this.spans.filter((span) => span.end === null))
  private undos: Step[] = []
  private redos: Step[] = []
  private recent: {
    activities: readonly Activity[]
    spans: readonly Span[]
    last: Activity | null
  } | null = null
  private ledger = new Ledger()
  private disk: TimeDisk | null = null
  private server: TimeServer | null = null
  private owner: string | null | undefined = undefined
  private openedFor: string | null | undefined = undefined
  private device = ''
  private cursor = 0
  private opening: Promise<void> = Promise.resolve()
  private exchanging: Promise<void> | null = null
  private again = false
  private channel: BroadcastChannel | null = null
  private unheard: Heard[] | null = null
  private readonly sendSoon = whenQuiet(() => void this.exchange(), SEND_AFTER)
  constructor(private readonly open: (owner: string | null) => Promise<TimeDisk> = openTimeDisk) {}
  private readonly minutesRead = new KeptMinutes()
  opened(how: Opening): Promise<void> {
    this.minutesRead.clear()
    this.server = how.server
    this.device = how.device
    if (how.owner === this.owner) return this.opening
    this.owner = how.owner
    this.opening = this.opening
      .then(() => this.switchTo(how.owner))
      .catch((error: unknown) => {
        log('warn', `time records did not open: ${String(error)}`)
      })
    return this.opening
  }
  private async switchTo(owner: string | null): Promise<void> {
    const opened = this.disk !== null
    this.disk?.close()
    this.disk = null
    this.channel?.close()
    this.channel = null
    this.ready = false
    const early = opened ? [] : this.ledger.pending(Infinity)
    const disk = await this.open(owner)
    this.hear(disk.name)
    const ledger = new Ledger(await disk.rows())
    const cursor = await disk.read(CURSOR)
    if (owner !== null) await this.carry(ledger, disk)
    await disk.put(early.map((row) => ledger.write(row.kind, row.id, row.value, row.at)))
    this.disk = disk
    this.openedFor = owner
    this.ledger = ledger
    this.cursor = typeof cursor === 'number' ? cursor : 0
    this.kept = null
    const unheard = this.unheard ?? []
    this.unheard = null
    ledger.heard(unheard)
    this.shown()
    this.ready = true
    if (this.server) unawaited(this.exchange())
  }
  private async carry(into: Ledger, disk: TimeDisk): Promise<void> {
    const local = await this.open(null)
    try {
      const rows = await local.rows()
      const minutes = await local.minutes(0, Infinity)
      if (!rows.length && !minutes.length) return
      const carried = rows
        .filter((row) => row.value !== null && !into.get(row.kind, row.id))
        .map((row) => into.write(row.kind, row.id, row.value, row.at))
      await disk.put(carried)
      const first = minutes[0]?.at ?? 0
      const held: Record<number, true> = Object.fromEntries(
        (await disk.minutes(first, (minutes.at(-1)?.at ?? first) + 1)).map((one) => [one.at, true]),
      )
      await disk.keepMinutes(
        minutes.filter((one) => !Object.hasOwn(held, one.at)),
        Date.now() - KEEP_MINUTES,
      )
      await local.clear()
    } finally {
      local.close()
    }
  }
  private shown(): void {
    this.activities = this.ledger
      .live('activity')
      .flatMap((row) => (row.value ? [activityOf(row.id, row.value)] : []))
      .filter((one): one is Activity => one !== null)
      .sort(byOrder)
    this.spans = this.ledger
      .live('span')
      .flatMap((row) => (row.value ? [spanOf(row.id, row.value)] : []))
      .filter((one): one is Span => one !== null)
      .sort(byStart)
    this.rules = this.ledger
      .live('rule')
      .flatMap((row) => (row.value ? [ruleOf(row.id, row.value)] : []))
      .filter((one): one is Rule => one !== null)
    this.recording = recordingOf(this.ledger.get('pref', TRACKING)?.value)
    const place: Record<string, number> = Object.fromEntries(this.activities.map((one, index) => [one.id, index]))
    const placeOf = (goal: Goal) => place[goal.activity] ?? 0
    this.goals = this.ledger
      .live('goal')
      .flatMap((row) => (row.value ? [goalOf(row.id, row.value)] : []))
      .filter((one): one is Goal => one !== null && Object.hasOwn(place, one.activity))
      .sort((one, other) => placeOf(one) - placeOf(other) || one.per.localeCompare(other.per))
    this.reminding = this.ledger.get('pref', REMINDERS)?.value?.on !== false
  }
  private hear(name: string): void {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel(name)
    this.channel = channel
    this.unheard = []
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (this.channel !== channel || !Array.isArray(event.data)) return
      const rows = event.data.filter(heardOf)
      if (this.unheard) this.unheard.push(...rows)
      else this.shownAfter(this.ledger.heard(rows))
    }
  }
  private shownAfter(rows: readonly Row[]): void {
    if (!rows.length) return
    if (rows.every((row) => row.kind === 'span')) this.spansChanged(rows)
    else this.shown()
  }
  private spansChanged(rows: readonly Row[]): void {
    const ids: Record<string, true> = Object.fromEntries(rows.map((row) => [row.id, true]))
    const spans = this.spans.filter((one) => !Object.hasOwn(ids, one.id))
    for (const id of Object.keys(ids)) {
      const value = this.ledger.get('span', id)?.value
      const span = value ? spanOf(id, value) : null
      if (span) spans.push(span)
    }
    this.spans = spans.sort(byStart)
  }
  private written(rows: readonly Row[]): void {
    if (!rows.length) return
    this.shownAfter(rows)
    const channel = this.channel
    const told: Heard[] = rows.map(({ kind, id, value, at }) => ({ kind, id, value, at }))
    void this.disk
      ?.put(rows)
      .then(() => {
        if (channel && this.channel === channel) channel.postMessage(told)
      })
      .catch((error: unknown) => {
        log('warn', `time records were not kept: ${String(error)}`)
      })
    if (this.server) this.sendSoon()
  }
  private write(kind: string, id: string, value: Record<string, unknown> | null): Row {
    return this.ledger.write(kind, id, value, Date.now())
  }
  activity(id: string | null): Activity | null {
    return this.activities.find((one) => one.id === id) ?? null
  }
  addActivity(
    name: string,
    tint: string | null = null,
    parent: string | null = null,
    icon: string | null = null,
  ): Activity {
    const activity: Activity = {
      id: crypto.randomUUID(),
      name: activityName(name),
      tint: tint ?? ACCENTS[this.activities.length % ACCENTS.length]?.id ?? null,
      icon: iconOf(icon),
      parent,
      archived: false,
      order: (this.activities.at(-1)?.order ?? 0) + 1,
    }
    this.written([this.write('activity', activity.id, activityValue(activity))])
    return activity
  }
  changeActivity(id: string, change: Partial<Omit<Activity, 'id'>>): void {
    const was = this.activity(id)
    if (!was) return
    const next = { ...was, ...change }
    if (!activityName(next.name)) return
    this.written([this.write('activity', id, activityValue(next))])
  }
  moveActivity(id: string, to: number): void {
    const live = this.activities.filter((one) => !one.archived)
    const moving = live.find((one) => one.id === id)
    if (!moving) return
    const next = live.filter((one) => one.id !== id)
    next.splice(Math.max(0, Math.min(next.length, to)), 0, moving)
    const rows = next.flatMap((one, index) =>
      one.order === index + 1 ? [] : [this.write('activity', one.id, activityValue({ ...one, order: index + 1 }))],
    )
    if (rows.length) this.written(rows)
  }
  removeActivity(id: string): void {
    const rows = [this.write('activity', id, null)]
    for (const rule of this.rules) {
      if (rule.activity === id) rows.push(this.write('rule', rule.id, null))
    }
    for (const goal of this.goals) {
      if (goal.activity === id) rows.push(this.write('goal', goal.id, null))
    }
    for (const span of this.spans) {
      if (span.activity === id) rows.push(this.write('span', span.id, spanValue({ ...span, activity: null })))
    }
    this.written(rows)
  }
  span(id: string): Span | null {
    return this.spans.find((one) => one.id === id) ?? null
  }
  addSpan(fields: SpanFields & { start: number }): Span {
    const span: Span = {
      id: crypto.randomUUID(),
      end: null,
      activity: null,
      tags: [],
      note: '',
      source: 'manual',
      place: null,
      label: null,
      device: this.device || null,
      ...fields,
    }
    if (span.end !== null && span.end < span.start) span.end = span.start
    this.written([this.write('span', span.id, spanValue(span))])
    return span
  }
  changeSpan(id: string, change: SpanFields): void {
    const was = this.span(id)
    if (!was) return
    const next = { ...was, ...change }
    if (next.end !== null && next.end < next.start) return
    this.written([this.write('span', id, spanValue(next))])
  }
  removeSpan(id: string): void {
    if (this.span(id)) this.written([this.write('span', id, null)])
  }
  start(activity: string, at = Date.now()): Span | null {
    const found = this.activity(activity)
    if (!found) return null
    if (found.archived) this.changeActivity(found.id, { archived: false })
    this.stop(at)
    return this.addSpan({ start: at, end: null, activity, source: 'timer' })
  }
  schedule(writes: readonly Write[]): Step | null {
    if (!writes.length) return null
    const after: (readonly [string, Span | null])[] = []
    for (const one of writes) {
      const entry =
        one.kind === 'remove'
          ? ([one.id, null] as const)
          : ([
              one.span.id,
              one.kind === 'add' ? { ...one.span, device: one.span.device ?? (this.device || null) } : one.span,
            ] as const)
      const at = after.findIndex(([id]) => id === entry[0])
      if (at === -1) after.push(entry)
      else after[at] = entry
    }
    const step: Step = { before: after.map(([id]) => [id, this.span(id)] as const), after }
    this.put(step.after)
    this.undos = [...this.undos, step].slice(-STEPS_KEPT)
    this.redos = []
    return step
  }
  undoSchedule(step: Step | null = this.undos.at(-1) ?? null): boolean {
    if (!step || !this.undos.includes(step)) return false
    this.undos = this.undos.filter((one) => one !== step)
    this.redos = [...this.redos, step]
    this.put(step.before)
    return true
  }
  redoSchedule(): boolean {
    const step = this.redos.at(-1)
    if (!step) return false
    this.redos = this.redos.slice(0, -1)
    this.undos = [...this.undos, step]
    this.put(step.after)
    return true
  }
  private put(spans: readonly (readonly [string, Span | null])[]): void {
    this.written(spans.map(([id, span]) => this.write('span', id, span ? spanValue(span) : null)))
  }
  stop(at = Date.now()): void {
    const rows = this.running.map((span) =>
      at >= span.start && at - span.start < MINUTE
        ? this.write('span', span.id, null)
        : this.write('span', span.id, spanValue({ ...span, end: Math.max(at, span.start) })),
    )
    this.written(rows)
  }
  record(on: boolean): void {
    this.written([this.write('pref', TRACKING, { on })])
  }
  async minutes(from: number, to: number): Promise<Minute[]> {
    await this.opening
    const found = (await this.disk?.minutes(from, to).catch(() => [])) ?? []
    this.minutesRead.put(from, to, found)
    return found
  }
  minutesKept(from: number, to: number): Minute[] | null {
    return this.minutesRead.of(from, to)
  }
  keepMinutes(minutes: readonly Minute[], now = Date.now()): void {
    if (!minutes.length) return
    this.minutesRead.clear()
    void this.disk?.keepMinutes(minutes, now - KEEP_MINUTES).catch((error: unknown) => {
      log('warn', `time minutes were not kept: ${String(error)}`)
    })
  }
  remind(on: boolean): void {
    this.written([this.write('pref', REMINDERS, { on })])
  }
  goalFor(activity: string, per: Per): Goal | null {
    return this.goals.find((one) => one.activity === activity && one.per === per) ?? null
  }
  setGoal(activity: string, per: Per, ms: number | null): void {
    const id = goalId(activity, per)
    const goal: Goal = { id, activity, per, ms: ms ?? 0 }
    this.written([this.write('goal', id, ms && ms > 0 ? goalValue(goal) : null)])
  }
  everything(): TimeRecord[] {
    return KINDS.flatMap((kind) =>
      this.ledger.live(kind).flatMap((row) => (row.value ? [{ kind, id: row.id, value: row.value }] : [])),
    )
  }
  bring(records: readonly TimeRecord[]): number {
    const rows = records
      .filter((one) => KINDS.includes(one.kind) && !this.ledger.get(one.kind, one.id)?.value)
      .map((one) => this.write(one.kind, one.id, one.value))
    this.written(rows)
    return rows.length
  }
  ruleFor(lane: Lane, place: string): Rule | null {
    return this.rules.find((one) => one.lane === lane && one.place === place) ?? null
  }
  countAs(lane: Lane, place: string, activity: string | null): void {
    const was = this.ruleFor(lane, place)
    if (activity === null) {
      if (was) this.written([this.write('rule', was.id, null)])
      return
    }
    const rule: Rule = { id: was?.id ?? crypto.randomUUID(), activity, lane, place }
    this.written([this.write('rule', rule.id, ruleValue(rule))])
  }
  lastUsed(): Activity | null {
    const { activities, spans } = this
    const known = this.recent
    if (known?.activities === activities && known.spans === spans) return known.last
    const last = lastUsedOf(activities, spans)
    this.recent = { activities, spans, last }
    return last
  }
  exchange(): Promise<void> {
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
  private async exchanged(): Promise<void> {
    await this.opening
    const { server, disk, ledger } = this
    if (!server || !disk || this.openedFor !== this.owner) return
    try {
      const done = await exchange(ledger, server, this.cursor)
      if (ledger !== this.ledger) return
      this.kept = done.reached
      this.cursor = done.cursor
      await disk.put(done.written)
      await disk.keep(CURSOR, done.cursor)
      if (done.written.length) this.shown()
    } catch (error) {
      log('info', `time records did not reach the account: ${String(error)}`)
    }
  }
}
