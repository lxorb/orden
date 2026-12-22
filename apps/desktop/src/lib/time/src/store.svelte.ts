import { ACCENTS } from '../../theme/src/api'
import { sayNotice, turned, unawaited, unlike } from '@orden/contracts'
import { putOrBack } from '../../held-database/src/api'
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
import type { SpanFields, Write } from './schedule'
import type { TimeRecord } from './written'

const CURSOR = 'cursor'
const STEPS_KEPT = 50
interface Change extends Pick<Row, 'kind' | 'id'> {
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
  private undos = $state.raw<Step[]>([])
  private redos: Step[] = []
  private step: Change[] | null = null
  private recent: {
    activities: readonly Activity[]
    spans: readonly Span[]
    last: Activity | null
  } | null = null
  private ledger = new Ledger()
  private disk: TimeDisk | null = null
  private shut = false
  private early: Row[] = []
  private keeping: Promise<unknown> = Promise.resolve()
  private refusals = 0
  private warned = false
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
        this.shut = true
        const early = this.early.splice(0)
        if (early.length) void this.keep(early, false)
      })
    return this.opening
  }
  private async switchTo(owner: string | null): Promise<void> {
    this.shut = this.disk !== null
    this.disk?.close()
    this.disk = null
    this.channel?.close()
    this.channel = null
    this.ready = false
    const disk = await this.open(owner)
    this.hear(disk.name)
    const ledger = new Ledger(await disk.rows())
    const cursor = await disk.read(CURSOR)
    if (owner !== null) await this.carry(ledger, disk)
    this.disk = disk
    this.openedFor = owner
    this.ledger = ledger
    this.undos = this.redos = []
    this.cursor = typeof cursor === 'number' ? cursor : 0
    this.kept = null
    const unheard = this.unheard ?? []
    this.unheard = null
    ledger.heard(unheard)
    this.shown()
    this.oneRuns()
    this.shut = false
    this.ready = true
    const early = this.early.splice(0)
    this.written(early.map((row) => ledger.write(row.kind, row.id, row.value, row.at)))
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
    const { channel, disk, ledger } = this
    if (!disk && !this.shut) {
      this.early.push(...rows)
      return true
    }
    try {
      await putOrBack(
        () => disk?.put(rows) ?? Promise.reject(new Error('they are not open')),
        () => disk?.rows() ?? Promise.resolve([]),
        (onDisk) => {
          const back = ledger.back(rows, onDisk)
          if (ledger === this.ledger) this.show(back)
        },
      )
    } catch (error) {
      this.refused(error, unasked)
      return false
    }
    if (!unasked) this.warned = false
    const told: Heard[] = rows.map(({ kind, id, value, at }) => ({ kind, id, value, at }))
    if (channel && this.channel === channel) channel.postMessage(told)
    if (this.server) this.sendSoon()
    return true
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
    const { ledger } = this
    void kept.then((ok) => {
      if (!ok && ledger === this.ledger) back()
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
    const its = (one: { activity: string | null }) => one.activity === id
    this.did(() => [
      this.write('activity', id, null),
      ...this.rules.filter(its).map((rule) => this.write('rule', rule.id, null)),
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
  removeSpan(id: string): void {
    if (this.span(id)) this.written([this.write('span', id, null)])
  }
  start(activity: string, at = Date.now()): Span | null {
    const found = this.activity(activity)
    if (!found) return null
    const span = this.made({ start: at, activity, source: 'timer' })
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
  undoSchedule(): boolean {
    const step = this.undos.at(-1)
    if (!step) return false
    this.undos = this.undos.slice(0, -1)
    this.redos = [...this.redos, step]
    const back = [...step].reverse().map(({ before, after, ...of }) => ({ ...of, before: after, after: before }))
    this.unless(this.turn(back), () => {
      this.redos = this.redos.filter((one) => one !== step)
      this.undos = [...this.undos, step]
    })
    return true
  }
  redoSchedule(): boolean {
    const step = this.redos.at(-1)
    if (!step) return false
    this.redos = this.redos.slice(0, -1)
    this.undos = [...this.undos, step]
    this.unless(this.turn(step), () => {
      this.undos = this.undos.filter((one) => one !== step)
      this.redos = [...this.redos, step]
    })
    return true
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
    void this.disk?.keepMinutes(minutes, now - KEEP_MINUTES).catch((error: unknown) => this.refused(error, true))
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
      this.shownAfter(done.written)
    } catch (error) {
      log('info', `time records did not reach the account: ${String(error)}`)
    }
  }
}
