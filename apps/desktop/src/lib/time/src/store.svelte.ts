import { accentIdFor } from '../../theme/src/api'
import { sayNotice, turned, unawaited, unlike } from '@orden/contracts'
import { log, oneAtATime, sentQuiet } from '../../platform/src/api'
import { lastUsedOf, ruleKey } from './counted'
import { openTimeDisk, type TimeDisk } from './disk'
import { exchange, type TimeServer } from './exchange'
import { carried, type Key, Ledger, type Row, written } from './ledger'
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
import { MinutesRead } from './minutes-read'
import type { SpanFields, Write } from './schedule'
import type { TimeRecord } from './written'

const STEPS_KEPT = 50
interface Change extends Key {
  readonly before: Row['value']
  readonly after: Row['value']
}
export type Step = readonly Change[]
const SEND_AFTER = 1500
const TRACKING = 'tracking'
const REMINDERS = 'reminders'
export const NOT_KEPT = 'Time records were not kept.'
const KINDS = ['activity', 'span', 'rule', 'goal', 'pref']
export interface Opening {
  owner: string | null
  server: TimeServer | null
  device: string
}
interface Records {
  readonly owner?: string | null
  readonly disk: TimeDisk | 'awaited' | 'refused'
  readonly ledger: Ledger
  readonly channel: BroadcastChannel | null
  readonly minutes: MinutesRead
}
const awaited = (): Records => ({
  disk: 'awaited',
  ledger: new Ledger(),
  channel: null,
  minutes: new MinutesRead(null),
})
function close({ disk, channel }: Records): void {
  channel?.close()
  if (typeof disk === 'object') disk.close()
}
const isKey = (value: unknown): value is Key => {
  if (typeof value !== 'object' || value === null) return false
  const { kind, id } = value as Record<string, unknown>
  return typeof kind === 'string' && typeof id === 'string'
}
const byStart = (one: Span, other: Span) => one.start - other.start || one.id.localeCompare(other.id)
const byOrder = (one: Activity, other: Activity) => one.order - other.order || one.name.localeCompare(other.name)
export class TimeStore {
  activities = $state.raw<Activity[]>([])
  readonly live = $derived(this.activities.filter((one) => !one.archived))
  readonly archived = $derived(this.activities.filter((one) => one.archived))
  spans = $state.raw<Span[]>([])
  rules = $state.raw<Rule[]>([])
  recording = $state(true)
  goals = $state.raw<Goal[]>([])
  reminding = $state(true)
  private records = $state.raw(awaited())
  readonly ready = $derived(typeof this.records.disk === 'object')
  readonly minutesRead = $derived(this.records.minutes)
  readonly running = $derived(this.spans.filter((span) => span.end === null))
  private undos = $state.raw<Step[]>([])
  private redos: Step[] = []
  private step: Change[] | null = null
  readonly lastUsed = $derived(lastUsedOf(this.activities, this.spans))
  private keeping: Promise<unknown> = Promise.resolve()
  private refusals = 0
  private warned = false
  private server: TimeServer | null = null
  private owner: string | null | undefined = undefined
  private device = ''
  private opening: Promise<void> = Promise.resolve()
  private readonly sendSoon = sentQuiet(() => void this.exchange(), SEND_AFTER)
  constructor(private readonly open: (owner: string | null) => Promise<TimeDisk> = openTimeDisk) {}
  opened(how: Opening): Promise<void> {
    this.server = how.server
    this.device = how.device
    this.owner = how.owner
    return this.settled(how.owner)
  }
  private settled(owner = this.owner): Promise<void> {
    this.opening = this.opening
      .then(() => (owner === undefined || owner === this.records.owner ? undefined : this.switchTo(owner)))
      .catch((error: unknown) => {
        log('warn', `time records did not open: ${String(error)}`)
        const early = this.ledger.unanswered()
        this.records = { ...this.records, disk: 'refused' }
        this.written(early)
      })
    return this.opening
  }
  private get ledger(): Ledger {
    return this.records.ledger
  }
  private async switchTo(owner: string | null): Promise<void> {
    if (this.records.disk !== 'awaited') this.use(awaited())
    const disk = await this.open(owner)
    const records: Records = {
      owner,
      disk,
      ledger: new Ledger(),
      channel: typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(disk.name),
      minutes: new MinutesRead(disk),
    }
    try {
      if (owner !== null) await this.carry(disk)
      await this.load(records, disk)
    } catch (error) {
      close(records)
      throw error
    }
    const early = this.ledger.unanswered()
    this.use(records)
    this.oneRuns()
    this.written(early.map((row) => records.ledger.write(row.kind, row.id, row.value, row.at)))
    if (this.server) unawaited(this.exchange())
  }
  private use(records: Records): void {
    close(this.records)
    this.records = records
    this.undos = this.redos = []
    this.shown()
  }
  private async carry(disk: TimeDisk): Promise<void> {
    const local = await this.open(null)
    try {
      const rows = await local.rows()
      const minutes = await local.minutes(0, Infinity)
      if (!rows.length && !minutes.length) return
      await disk.put(rows, carried)
      const first = minutes[0]?.at ?? 0
      const held: Record<number, true> = Object.fromEntries(
        (await disk.minutes(first, (minutes.at(-1)?.at ?? first) + 1)).map((one) => [one.at, true]),
      )
      await disk.keepMinutes(
        minutes.filter((one) => !Object.hasOwn(held, one.at)),
        Date.now() - KEEP_MINUTES,
      )
      await local.drop(rows, minutes.at(-1)?.at ?? 0)
    } finally {
      local.close()
    }
  }
  private shown(): void {
    this.activities = this.ledger.read('activity', activityOf).sort(byOrder)
    this.spans = this.ledger.read('span', spanOf).sort(byStart)
    this.rules = Object.values(Object.fromEntries(this.allRules().map((one) => [ruleKey(one.lane, one.place), one])))
    this.recording = recordingOf(this.ledger.get('pref', TRACKING)?.value)
    const place: Record<string, number> = Object.fromEntries(this.activities.map((one, index) => [one.id, index]))
    const placeOf = (goal: Goal) => place[goal.activity] ?? 0
    this.goals = this.ledger
      .read('goal', goalOf)
      .filter((one) => Object.hasOwn(place, one.activity))
      .sort((one, other) => placeOf(one) - placeOf(other) || one.per.localeCompare(other.per))
    this.reminding = this.ledger.get('pref', REMINDERS)?.value?.on !== false
  }
  private allRules(): Rule[] {
    return this.ledger.read('rule', ruleOf).sort((one, other) => (one.id < other.id ? 1 : -1))
  }
  private async load(records: Records, disk: TimeDisk): Promise<void> {
    const { ledger, channel } = records
    const loaded = disk.rows().then((rows) => ledger.take(rows))
    let taking = loaded
    if (channel)
      channel.onmessage = (event: MessageEvent<unknown>) => {
        const keys = Array.isArray(event.data) ? event.data.filter(isKey) : []
        taking = taking
          .then(async () => this.took(records, await disk.rows(keys)))
          .catch((error: unknown) => log('warn', `time records of another window were not read: ${String(error)}`))
      }
    await loaded
  }
  private took(records: Records, onDisk: readonly Row[]): void {
    records.ledger.take(onDisk)
    if (records === this.records) this.shownAfter(onDisk)
  }
  private shownAfter(rows: readonly Row[]): void {
    if (!rows.length) return
    this.show(rows)
    this.oneRuns()
  }
  private show(rows: readonly Row[]): void {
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
  private oneRuns(): void {
    const newest = this.running.at(-1)
    if (newest)
      this.written(
        this.running.slice(0, -1).map((span) => this.ended(span, newest.start)),
        true,
      )
  }
  private written(rows: readonly Row[], unasked = false): void {
    void this.landed(rows, unasked)
  }
  private landed(rows: readonly Row[], unasked = false): Promise<boolean> {
    if (!rows.length) return Promise.resolve(true)
    this.shownAfter(rows)
    const kept = this.keep(rows, unasked)
    this.keeping = Promise.all([this.keeping, kept])
    return kept
  }
  private async keep(rows: readonly Row[], unasked: boolean): Promise<boolean> {
    const { records } = this
    const { disk, ledger } = records
    if (disk === 'awaited') return true
    try {
      if (disk === 'refused') throw new Error('they are not open')
      ledger.take(await disk.put(rows, written))
      ledger.answered(rows)
    } catch (error) {
      ledger.answered(rows)
      if (records === this.records) this.show(rows)
      this.refused(error, unasked)
      return false
    }
    if (!unasked) this.warned = false
    this.tell(records, rows)
    if (this.server) this.sendSoon()
    return true
  }
  private tell(records: Records, rows: readonly Row[]): void {
    if (rows.length && this.records === records)
      records.channel?.postMessage(rows.map(({ kind, id }): Key => ({ kind, id })))
  }
  private refused(error: unknown, unasked: boolean): void {
    log('warn', `time records were not kept: ${String(error)}`)
    if (!unasked) this.refusals += 1
    if (!unasked || !this.warned) sayNotice(NOT_KEPT)
    this.warned = true
  }
  async keeps<T>(change: () => T | Promise<T>): Promise<T | null> {
    const before = this.refusals
    const answer = await change()
    await this.keeping
    return this.refusals === before ? answer : null
  }
  private unless(kept: Promise<boolean>, back: () => void): void {
    const { records } = this
    void kept.then((ok) => {
      if (!ok && records === this.records) back()
    })
  }
  private write(kind: string, id: string, after: Row['value']): Row {
    this.step?.push({ kind, id, before: this.ledger.get(kind, id)?.value ?? null, after })
    return this.ledger.write(kind, id, after, Date.now())
  }
  private did(rows: () => readonly Row[]): Step | null {
    const step: Change[] = (this.step = [])
    try {
      this.unless(this.landed(rows()), () => (this.undos = this.undos.filter((one) => one !== step)))
    } finally {
      this.step = null
    }
    if (!step.some(({ before, after }) => unlike(before, after).length)) return null
    this.undos = [...this.undos, step].slice(-STEPS_KEPT)
    this.redos = []
    return step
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
    const said = activityName(name)
    const folded = said.toLocaleLowerCase()
    const named = this.activities.filter((one) => one.name.toLocaleLowerCase() === folded)
    const known = named.find((one) => !one.archived) ?? named[0]
    if (known) {
      if (known.archived) this.changeActivity(known.id, { archived: false })
      return { ...known, archived: false }
    }
    const activity: Activity = {
      id: crypto.randomUUID(),
      name: said,
      tint: tint ?? accentIdFor(said),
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
    const moving = this.live.find((one) => one.id === id)
    if (!moving) return
    const next = this.live.filter((one) => one.id !== id)
    next.splice(Math.max(0, Math.min(next.length, to)), 0, moving)
    const rows = next.flatMap((one, index) =>
      one.order === index + 1 ? [] : [this.write('activity', one.id, activityValue({ ...one, order: index + 1 }))],
    )
    if (rows.length) this.written(rows)
  }
  removeActivity(id: string): void {
    const its = (one: { activity: string | null }) => one.activity === id
    const places = this.rules.filter(its).map((one) => ruleKey(one.lane, one.place))
    this.did(() => [
      this.write('activity', id, null),
      ...this.allRules()
        .filter((one) => its(one) || places.includes(ruleKey(one.lane, one.place)))
        .map((rule) => this.write('rule', rule.id, null)),
      ...this.goals.filter(its).map((goal) => this.write('goal', goal.id, null)),
      ...this.spans.filter(its).map((span) => this.writeSpan({ ...span, activity: null })),
    ])
  }
  span(id: string): Span | null {
    return this.spans.find((one) => one.id === id) ?? null
  }
  private writeSpan(span: Span): Row {
    return this.write('span', span.id, spanValue(span))
  }
  private made(fields: Partial<Span> & { start: number }): Span {
    const span: Span = {
      id: crypto.randomUUID(),
      end: null,
      activity: null,
      tags: [],
      note: '',
      source: 'manual',
      place: null,
      label: null,
      ...fields,
      device: fields.device ?? (this.device || null),
    }
    if (span.end !== null && span.end < span.start) span.end = span.start
    return span
  }
  private changed(id: string, change: SpanFields): Row[] {
    const value = this.ledger.get('span', id)?.value
    const next = value && spanOf(id, { ...value, ...change })
    return next ? [this.writeSpan(next)] : []
  }
  private ended(span: Span, at: number): Row {
    if (at >= span.start && at - span.start < MINUTE) return this.write('span', span.id, null)
    return this.writeSpan({ ...span, end: Math.max(at, span.start) })
  }
  addSpan(fields: SpanFields & { start: number }): Span {
    const span = this.made(fields)
    this.written([this.writeSpan(span)], true)
    return span
  }
  changeSpan(id: string, change: SpanFields): void {
    this.written(this.changed(id, change), true)
  }
  get current(): Span | null {
    return this.running[0] ?? null
  }
  turnTo(activity: string): void {
    if (this.current?.activity !== activity) this.start(activity)
  }
  start(activity: string, at = Date.now(), id: string = crypto.randomUUID()): Span | null {
    const found = this.activity(activity)
    if (!found || this.ledger.get('span', id)) return null
    const span = this.made({ id, start: at, activity, source: 'timer' })
    this.did(() => [
      ...(found.archived ? [this.write('activity', found.id, activityValue({ ...found, archived: false }))] : []),
      ...this.running.map((one) => this.ended(one, at)),
      this.writeSpan(span),
    ])
    return span
  }
  stop(at = Date.now()): void {
    this.did(() => this.running.map((span) => this.ended(span, at)))
  }
  schedule(writes: readonly Write[]): Step | null {
    return this.did(() =>
      writes.flatMap((one) => {
        if (one.kind === 'add') return [this.writeSpan(this.made(one.span))]
        return one.kind === 'change' ? this.changed(one.id, one.change) : [this.write('span', one.id, null)]
      }),
    )
  }
  isLast(step: Step): boolean {
    return this.undos.at(-1) === step
  }
  private passed(from: 'undos' | 'redos', to: 'undos' | 'redos', changes: (step: Step) => Step): boolean {
    const step = this[from].at(-1)
    if (!step) return false
    this[from] = this[from].slice(0, -1)
    this[to] = [...this[to], step]
    this.unless(this.turn(changes(step)), () => {
      this[to] = this[to].filter((one) => one !== step)
      this[from] = [...this[from], step]
    })
    return true
  }
  undoSchedule(): boolean {
    return this.passed('undos', 'redos', (step) =>
      [...step].reverse().map(({ before, after, ...of }) => ({ ...of, before: after, after: before })),
    )
  }
  redoSchedule(): boolean {
    return this.passed('redos', 'undos', (step) => step)
  }
  private turn(step: Step): Promise<boolean> {
    return this.landed(
      step.flatMap(({ kind, id, before, after }) => {
        const now = this.ledger.get(kind, id)?.value ?? null
        const next = turned(now, before, after)
        const stays = !unlike(next, now).length || (kind === 'span' && next && !spanOf(id, next))
        return stays ? [] : [this.write(kind, id, next)]
      }),
    )
  }
  record(on: boolean): void {
    this.written([this.write('pref', TRACKING, { on })])
  }
  async minutes(from: number, to: number): Promise<Minute[]> {
    await this.opening
    return this.minutesRead.read(from, to)
  }
  keepMinutes(minutes: readonly Minute[], now = Date.now()): void {
    const { disk } = this.records
    if (!minutes.length || typeof disk !== 'object') return
    void disk.keepMinutes(minutes, now - KEEP_MINUTES).catch((error: unknown) => this.refused(error, true))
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
    return KINDS.flatMap((kind) => this.ledger.live(kind).map((row) => ({ kind, ...row })))
  }
  async bring(records: readonly TimeRecord[]): Promise<number> {
    const rows = records
      .filter((one) => KINDS.includes(one.kind) && !this.ledger.get(one.kind, one.id)?.value)
      .map((one) => this.write(one.kind, one.id, one.value))
    return (await this.landed(rows)) ? rows.length : 0
  }
  ruleFor(lane: Lane, place: string): Rule | null {
    return this.rules.find((one) => one.lane === lane && one.place === place) ?? null
  }
  countAs(lane: Lane, place: string, activity: string | null): void {
    const its = this.allRules().filter((one) => ruleKey(one.lane, one.place) === ruleKey(lane, place))
    const id = its.at(-1)?.id ?? crypto.randomUUID()
    this.written([
      ...its.filter((one) => activity === null || one.id !== id).map((one) => this.write('rule', one.id, null)),
      ...(activity === null ? [] : [this.write('rule', id, ruleValue({ id, activity, lane, place }))]),
    ])
  }
  readonly exchange = oneAtATime(() => this.exchanged())
  private async exchanged(): Promise<void> {
    await this.settled()
    const { server, records } = this
    const { disk, ledger } = records
    if (!server || typeof disk !== 'object' || records.owner !== this.owner) return
    try {
      await exchange(
        disk,
        server,
        (most) => ledger.pending(most),
        (rows) => {
          this.took(records, rows)
          this.tell(records, rows)
        },
      )
    } catch (error) {
      log('info', `time records did not reach the account: ${String(error)}`)
    }
  }
}
