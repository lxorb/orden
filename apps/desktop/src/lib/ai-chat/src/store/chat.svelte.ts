import { untrack } from 'svelte'
import { answerThreadSpaces } from '../../../automation/src/api'
import {
  region,
  without,
  keep,
  amend,
  stored,
  storedText,
  afterQuiet,
  whenQuiet,
  inTurn,
  invoke,
  locksWork,
  onceAFrame,
  log,
  stands,
} from '../../../platform/src/api'
import { unawaited } from '@orden/contracts'
import { message, prompt } from '../../../ui-kit/src/api'
import { owes, writing } from '../../../parting/src/api'
import { workspace, agentMarks } from '../../../workspace/src/api'
import { unlisted } from '../chat/catalogue'
import { nextEffort, within } from '../chat/effort'
import { answerFreed, claimAnswer, unclaimAnswer } from '../chat/claims'
import { noticeWords } from '../chat/notices'
import { headOf as listedHeadOf, wordsOf } from '../chat/thread-file'
import {
  branchThread,
  chatsOf,
  deleteThread,
  findParents,
  unreadOf,
  isDeleted,
  isHere,
  isNew,
  staysDeleted,
  keepOwed,
  keepThread,
  latestThread,
  leaveTo,
  lend,
  listEveryThread,
  type Listed,
  newThread,
  onceKept,
  otherWindowDeleted,
  otherWindowStopped,
  otherWindowWrote,
  oneHere,
  putFields,
  readThread,
  sayStopped,
  storedThread,
  takeBack,
  threadCopy,
  threadText,
  writeThread,
} from '../chat/threads'
import {
  type Draft,
  type Effort,
  type Engine,
  type EngineEvent,
  FIRST_MODE,
  type Goal,
  type Mode,
  type ModelInfo,
  type Part,
  type Stop,
  type Thread,
  type Turn,
  type Usage,
  nextMode,
  ai,
  FIRST_STATE,
  type Move,
  movedKeys,
  movedTo,
  next as nextState,
  onMoves,
  type SessionEvent,
  type SessionState,
  statesOf,
  steers,
  type Provider,
} from '../../../ai-providers/src/api'
import { added, noUsage } from '../chat/usage'
import { tasks } from '../commands/tasks.svelte'
import { chatsUnread, panelKeepsUnread } from '../unread.svelte'
import { threadMarkdown } from './export'
import { halted, readOutside, toldTurn } from '../chat/transcript'
import { type Answer, type AnswerEvent, isLive, nextAnswer } from './answer'
import { type Around, aroundMay, chipsMay, draftOf } from './gather'
import type { Mention } from './mentions'
import { OLD_KEY, oldSpaces, threadFromAsk } from './migrate'
import {
  effortFor,
  lastMode,
  lastOpen,
  modelFor,
  rememberEffort,
  rememberMode,
  rememberModel,
  rememberOpen,
} from './prefs'
import type { Attached, Ended, Once, Panel, Way } from '../commands/types'
import { engineOf } from './setup'
import { snapshot } from './snapshot'
import { keepWaiting, takeWaiting, type Waiting } from './waiting'
import { tokens } from './numbers'
import { switchCost } from '../switch-cost'
import { editMessage, lastMessage, openRewind, switchBranch } from '../review/index'

const AFTER_RESET = 30_000
const KEEP_QUIET = 1_000
const KEEP_AT_MOST = 3_000
const ANSWER_BEAT = 30_000
const NO_PROVIDER = 'Add an AI provider in Settings first.'
export interface Queued {
  id: string
  text: string
  chips: Mention[]
  around: Around
  once?: Way
  signal?: AbortSignal
  settle?: (ended: Ended) => void
  at: 'next' | 'back' | 'leaving'
}
const queuedWords = (text: string): Queued => ({
  id: crypto.randomUUID(),
  text,
  chips: [],
  around: { front: null, selection: '' },
  at: 'next',
})
const isLeaving = (one: Queued): boolean => one.at === 'leaving'
const isQueued = (one: Queued): boolean => !isLeaving(one)
export interface Head {
  id: string
  title: string
  parent: string | null
  provider: string
  model: string
  effort: Effort
  mode: Mode
  fast: boolean
  usage: Usage
  archived: boolean
  goal: Goal | null
  kept: boolean
  elsewhere: boolean
}
export type ChatHost = string
function headOf(thread: Thread): Head {
  return {
    id: thread.id,
    title: thread.title,
    parent: thread.parent ?? null,
    provider: thread.provider,
    model: thread.model,
    effort: thread.effort,
    mode: thread.mode,
    fast: !!thread.fast,
    usage: { ...thread.usage },
    archived: !!thread.archived,
    goal: thread.goal ? { ...thread.goal, budget: { ...thread.goal.budget } } : null,
    kept: !isNew(thread),
    elsewhere: !!thread.elsewhere,
  }
}
const SWITCH_KEY = 'orden:ai-switch-asks'
const PARENTS_KEY = 'orden:ai-helpers-parented'
class Chat implements Panel {
  every = $state.raw<Listed[]>([])
  heads = $derived(chatsOf(this.every))
  unread = $derived(unreadOf(this.every))
  states = $derived(statesOf(this.every))
  head = $state.raw<Head | null>(null)
  turns = $state.raw<Turn[]>([])
  private lives = $state.raw<Readonly<Record<string, Answer>>>({})
  private going = $derived(Object.entries(this.lives).flatMap(([id, one]) => (isLive(one) ? [{ id, ...one }] : [])))
  running = $derived<readonly string[]>(this.going.map((one) => one.id))
  pending = $derived<Record<string, Draft>>(
    Object.fromEntries(this.going.flatMap(({ id, sent }) => (sent ? [[id, sent]] : []))),
  )
  steering = $derived<Record<string, readonly string[]>>(
    Object.fromEntries(this.going.map((one) => [one.id, one.steering])),
  )
  resets = $derived<Record<string, { until: number; waiting: boolean }>>(
    Object.fromEntries(
      Object.entries(this.lives).flatMap(([id, one]) =>
        isLive(one) ? [] : [[id, { until: one.until, waiting: one.at === 'waiting' }]],
      ),
    ),
  )
  private lines = $state.raw<Readonly<Record<string, readonly Queued[]>>>({})
  queued = $derived<Record<string, readonly Queued[]>>(
    Object.fromEntries(
      Object.entries(this.lines).flatMap(([id, line]) => (line.some(isQueued) ? [[id, line.filter(isQueued)]] : [])),
    ),
  )
  trouble = $state<string | null>(null)
  text = $state('')
  chips = $state.raw<Mention[]>([])
  dropped = $state.raw<readonly string[]>([])
  listing = $state(false)
  popover = $state<'model' | 'context' | null>(null)
  unfolded = $state(false)
  models = $state.raw<Record<string, ModelInfo[]>>({})
  focusAsked = $state(0)
  host = $state<ChatHost>('side')
  private spaces: readonly string[] = []
  private space = ''
  private started = false
  private live = new Map<string, Thread>()
  private open: Thread | null = null
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private changed = new Set<string>()
  private everything = false
  private readonly draw = onceAFrame(() => this.redraw())
  private asking = new Map<string, Promise<ModelInfo[]>>()
  get thread(): Thread | null {
    return this.open
  }
  get root(): string | null {
    return this.open ? (spaceOfThread(this.open)?.root ?? null) : (workspace.activeSpace?.root ?? null)
  }
  threadOf(id: string): Thread | null {
    return this.live.get(id) ?? (this.open?.id === id ? this.open : null)
  }
  private providerForNew(): Provider | null {
    return ai.providerFor('ask')
  }
  get provider(): Provider | null {
    return this.providerOf(this.head)
  }
  private providerOf(head: Pick<Head, 'provider'> | null): Provider | null {
    return (head && ai.provider(head.provider)) ?? this.providerForNew()
  }
  get model(): ModelInfo | null {
    return this.head && this.modelOf(this.head)
  }
  private modelOf(head: Pick<Head, 'provider' | 'model'>): ModelInfo | null {
    const provider = this.providerOf(head)
    return (
      provider && (this.models[provider.id]?.find((one) => one.id === head.model) ?? unlisted(provider, head.model))
    )
  }
  know(spaces: readonly string[]): void {
    if (this.started && spaces.length === this.spaces.length && spaces.every((one, at) => one === this.spaces[at]))
      return
    this.spaces = [...spaces]
    if (this.started) {
      void this.arrive()
      return
    }
    this.started = true
    otherWindowWrote((id) => this.heardWritten(id))
    otherWindowDeleted((id) => this.heardDeleted(id))
    otherWindowStopped((id) => this.end(id, 'stop', false))
    onMoves((moves) => this.moved(moves))
    this.listing = false
    this.popover = null
    if (!this.open) this.show(this.fresh())
    void this.arrive()
  }
  here(space: string): void {
    this.space = space
    const open = this.open
    if (!open || !isNew(open) || !space || open.space === space) return
    if (this.running.includes(open.id)) return
    open.space = space
  }
  private moved(moves: readonly Move[]): void {
    for (const thread of new Set([...this.live.values(), ...(this.open ? [this.open] : [])]))
      thread.provider = movedTo(thread.provider, moves)
    for (const one of moves) this.asking.delete(one.from)
    this.models = movedKeys(this.models, moves)
    this.every = this.merged(this.every.map((one) => ({ ...one, provider: movedTo(one.provider, moves) })))
    this.redraw()
  }
  private arrived = false
  private async arrive(): Promise<void> {
    const spaces = this.spaces
    for (const space of spaces) await this.adoptOldAsk(space)
    const read = await this.listed(spaces)
    if (this.spaces !== spaces) return
    this.every = this.merged(read)
    const heads = this.every
    unawaited(this.findParentsOnce(spaces))
    if (this.arrived || !spaces.length) return
    this.arrived = true
    const from = await this.wordsBack(heads)
    const { last, before } = from === undefined ? lastOpen() : { last: from, before: [] }
    const id =
      heads.find((one) => one.id === last)?.id ?? heads.find((one) => before.includes(one.id) && !one.archived)?.id
    const open = this.open
    if (id && (!open || (isNew(open) && !this.running.includes(open.id)))) await this.openThread(id, false)
  }
  private async adoptOldAsk(space: string): Promise<void> {
    const left = () => oldSpaces(stored(OLD_KEY))
    const adopt = async () => {
      const old = left()[space]
      const provider = this.providerForNew()
      if (old === undefined || !provider) return
      const thread = threadFromAsk(old, space, provider.id, provider.model)
      const id = `ask-${space}`
      if (thread && !(await threadText(space, id))) await writeThread({ ...thread, id })
      else if (thread && !(await readThread(space, id))) return
      amend(OLD_KEY, (was) => {
        const rest = without(oldSpaces(was()), space)
        return Object.keys(rest).length ? { spaces: rest } : undefined
      })
    }
    if (left()[space] === undefined) return
    await inTurn(
      () => OLD_KEY,
      (turn) => turn.write(adopt),
      ANSWER_BEAT,
    ).catch(() => undefined)
  }
  private spared = 0
  private async listed(spaces: readonly string[]): Promise<Listed[]> {
    const { spared } = this
    const read = await listEveryThread(spaces).catch(() => this.every)
    return spared === this.spared ? read : this.listed(spaces)
  }
  private async refreshHeads(): Promise<void> {
    const spaces = this.spaces
    const heads = await this.listed(spaces)
    if (this.spaces === spaces) this.every = this.merged(heads)
  }
  private relist(): void {
    this.every = this.merged(this.every)
  }
  private words = new WeakMap<Thread, { at: string; words: string }>()
  private wordsIn(thread: Thread): string {
    const at = `${thread.updated}:${thread.turns.length}:${thread.turns.at(-1)?.parts.length ?? 0}`
    const known = this.words.get(thread)
    if (known?.at === at) return known.words
    const words = wordsOf(thread)
    this.words.set(thread, { at, words })
    return words
  }
  private merged(read: readonly Listed[]): Listed[] {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read here, never drawn
    const lines = new Map<string, Listed>()
    for (const one of read) if (!isDeleted(one.id)) lines.set(one.id, one)
    for (const thread of this.live.values()) {
      if (isDeleted(thread.id)) continue
      const listed = !isNew(thread) || this.running.includes(thread.id)
      if (listed && this.spaces.includes(thread.space)) {
        lines.set(thread.id, {
          ...listedHeadOf(thread, this.wordsIn(thread)),
          space: thread.space,
          ...(thread.elsewhere ? { elsewhere: true } : {}),
        })
      } else lines.delete(thread.id)
    }
    return [...lines.values()].sort((a, b) => b.updated - a.updated).map((one) => this.settled(one))
  }
  private settled<T extends Pick<Listed, 'id' | 'state' | 'elsewhere'>>(head: T): T {
    const state = head.state ?? FIRST_STATE
    if (this.running.includes(head.id) || head.elsewhere || tasks.of(head.id).length || this.resets[head.id]?.waiting)
      return head
    const now = nextState(state, { type: 'relaunch' })
    return now === state ? head : { ...head, state: now }
  }
  private settledRead(thread: Thread): Thread {
    const { state } = this.settled(thread)
    if (state !== undefined) thread.state = state
    return thread
  }
  move(thread: Thread, event: SessionEvent): void {
    const was: SessionState = thread.archived ? 'archived' : (thread.state ?? FIRST_STATE)
    const now = nextState(was, event)
    if (now === was) return
    if (now === 'archived') thread.archived = true
    else {
      delete thread.archived
      thread.state = now
    }
    this.relist()
    if (thread === this.open) this.head = headOf(thread)
    if (this.lives[thread.id]?.at !== 'claiming') void this.kept(thread)
  }
  private async kept(thread: Thread): Promise<void> {
    if (!isNew(thread)) await keepThread(thread).catch(() => undefined)
  }
  worked(id: string): void {
    const thread = this.threadOf(id)
    if (!thread || this.running.includes(id)) return
    this.move(thread, { type: tasks.of(id).length ? 'wait' : 'idle' })
  }
  async pin(id: string, on = true): Promise<void> {
    const thread = await this.held(id)
    if (!thread) return
    if (on) thread.pinned = Date.now()
    else delete thread.pinned
    this.relist()
    await this.kept(thread)
  }
  private async findParentsOnce(spaces: readonly string[]): Promise<void> {
    let wrote = 0
    for (const space of spaces) {
      const key = `${PARENTS_KEY}:${space}`
      if (!space || stored(key) === true) continue
      try {
        wrote += await findParents(space)
        amend(key, () => true)
      } catch {
        // Tried again next launch.
      }
    }
    if (wrote) await this.refreshHeads()
  }
  private spaceOf(id: string): string {
    return this.live.get(id)?.space ?? this.every.find((one) => one.id === id)?.space ?? this.space
  }
  private fresh(): Thread {
    const provider = this.providerForNew()
    const model = provider ? modelFor(provider) : ''
    const effort = provider ? effortFor(provider.id, model) : 'auto'
    return newThread(this.space || (this.spaces[0] ?? ''), provider?.id ?? '', model, effort, lastMode())
  }
  follow(provider: Provider | null): void {
    const thread = this.open
    if (!thread || !isNew(thread) || !provider || thread.provider === provider.id) return
    if (this.running.includes(thread.id)) return
    thread.provider = provider.id
    thread.model = modelFor(provider)
    thread.effort = effortFor(provider.id, thread.model)
    thread.usage = noUsage(null)
    this.head = headOf(thread)
    void this.loadModels(provider)
  }
  private show(thread: Thread): void {
    this.choices++
    if (thread !== this.open) this.editing = null
    const left = thread !== this.open && this.holding ? this.open : null
    if (left) this.changing = null
    const before = this.open
    this.open = thread
    this.live.set(thread.id, isHere(thread))
    if (before && before !== thread) this.spare(before)
    if (left) this.drain(left)
    this.trouble = null
    this.dropped = []
    this.everything = true
    this.redraw()
    if (thread.turns.length) rememberOpen(thread.id)
    if (thread.elsewhere) this.askSoon(thread.id)
    const provider = ai.provider(thread.provider)
    if (provider) void this.loadModels(provider)
  }
  private showAgain({ turns }: Thread): void {
    const was = new Map(this.turns.map((one) => [one.id, JSON.stringify(one)]))
    for (const turn of turns) {
      if (was.get(turn.id) !== JSON.stringify(turn)) this.changed.add(turn.id)
    }
    this.redraw()
  }
  private choices = 0
  async openThread(id: string, focus = true): Promise<void> {
    const choice = ++this.choices
    const held = await this.held(id)
    if (!held || choice !== this.choices) return
    this.listing = false
    agentMarks.open = null
    this.show(held)
    if (focus) this.focus()
  }
  newThread(): void {
    this.listing = false
    this.popover = null
    agentMarks.open = null
    this.choices++
    const open = this.open
    if (open && isNew(open) && !this.running.includes(open.id) && !this.queued[open.id]?.length) {
      this.focus()
      return
    }
    this.show(this.fresh())
    rememberOpen(null)
    this.focus()
  }
  ensure(): Thread {
    const open = this.open
    if (open) return open
    const made = this.fresh()
    this.show(made)
    return made
  }
  startHere(text: string, chips: Mention[], around: Around): { thread: Thread; ended: Promise<Ended> } {
    this.know(workspace.spaces.map((one) => one.id))
    this.here(workspace.activeSpaceId ?? '')
    const thread = { ...this.fresh(), mode: FIRST_MODE }
    this.live.set(thread.id, isHere(thread))
    return { thread, ended: this.sendIn(thread, text, chips, around) }
  }
  sendIn(thread: Thread, text: string, chips: Mention[], around: Around): Promise<Ended> {
    return new Promise((settle) => {
      this.enqueue(thread, { id: crypto.randomUUID(), text, chips, around, at: 'next', settle })
    })
  }
  watched = $state.raw<Readonly<Record<string, readonly Turn[]>>>({})
  private readonly watching = new Set<Thread>()
  private readonly drawWatched = onceAFrame(() => {
    this.watched = Object.fromEntries([...this.watching].map((one) => [one.id, [...one.turns]]))
  })
  watch(thread: Thread): void {
    this.watching.add(thread)
    this.watched = { ...this.watched, [thread.id]: [...thread.turns] }
  }
  peek(id: string): () => void {
    let left = false
    void this.held(id).then((thread) => {
      if (thread && !left) this.watch(thread)
    })
    return () => {
      left = true
      for (const one of [...this.watching]) if (one.id === id) this.unwatch(one)
      const thread = this.live.get(id)
      if (thread) this.spare(thread)
    }
  }
  unwatch(thread: Thread): void {
    if (!this.watching.delete(thread)) return
    this.watched = Object.fromEntries(Object.entries(this.watched).filter(([id]) => id !== thread.id))
    this.spare(thread)
  }
  adopt(thread: Thread, open = false): void {
    this.live.set(thread.id, isHere(thread))
    if (open) {
      this.listing = false
      this.show(thread)
    }
    this.relist()
    void keepThread(thread)
      .catch(() => undefined)
      .then(() => this.refreshHeads())
  }
  startAside(space: string, title: string, mode: Mode, text: string, only?: string[]): Promise<Ended> {
    const thread = { ...this.fresh(), space, title, mode, ...(only ? { only } : {}) }
    this.adopt(thread)
    return this.turn(thread, text)
  }
  touched(thread: Thread): void {
    this.live.set(thread.id, isHere(thread))
    this.relist()
    if (thread === this.open) {
      this.everything = true
      this.draw()
    }
    void this.kept(thread)
  }
  answered(thread: Thread): void {
    thread.answered = Date.now()
    this.live.set(thread.id, isHere(thread))
    this.relist()
    void this.kept(thread)
  }
  async saw(id: string): Promise<void> {
    const thread = this.threadOf(id) ?? (await this.held(id))
    if (!thread) return
    const seen = Date.now()
    thread.seen = seen
    this.relist()
    await this.kept(thread)
  }
  showThreads(query = ''): void {
    if (this.listing && !query) {
      this.listing = false
      this.focus()
      return
    }
    this.popover = null
    this.listing = true
    this.listQuery = query
    void this.refreshHeads()
  }
  listQuery = $state('')
  focus(): void {
    this.focusAsked++
  }
  private redraw(): void {
    const thread = this.open
    if (!thread) {
      this.turns = []
      this.head = null
      return
    }
    this.turns = snapshot(thread.turns, this.turns, this.everything ? 'all' : this.changed)
    this.head = headOf(thread)
    this.changed.clear()
    this.everything = false
  }
  private heard(thread: Thread, event: EngineEvent): void {
    if (event.type === 'turn') {
      this.changed.add(event.turn.id)
      if (event.turn.role === 'you') {
        if (!answerIn(thread.own?.turns)) delete thread.own?.turns
        if (event.turn.steered) this.tookSteered(thread, event.turn.draft?.text ?? '')
        else {
          this.step(thread.id, { type: 'asked' })
          if (thread === this.open) this.redraw()
        }
      } else {
        if (event.turn.parts.some(answers)) delete thread.own?.turns
        this.answeringIn(thread, event.turn)
      }
    } else if (event.type === 'part') {
      if (answers(event.part)) delete thread.own?.turns
      this.changed.add(event.turn)
      if (event.part.kind === 'tool' && event.part.state === 'asking') {
        this.answered(thread)
        this.move(thread, { type: 'ask' })
      } else if (!stillAsking(thread, event.turn)) this.move(thread, { type: 'answered' })
      this.grew(thread, event.part)
    } else if (event.type === 'done') {
      this.everything = true
    }
    if (thread === this.open) this.draw()
    if (this.watching.has(thread)) this.drawWatched()
  }
  get answeredElsewhere(): boolean {
    return !!this.open?.elsewhere
  }
  private readonly unkept = new Set<Thread>()
  private readonly keepSoon = afterQuiet(() => this.keepAnswers(), KEEP_QUIET, KEEP_AT_MOST)
  private answeringIn(thread: Thread, turn: Turn): void {
    thread.answering = turn.id
    this.beat ??= setInterval(() => this.answersAlive(), ANSWER_BEAT)
    this.unkept.delete(thread)
    const listed = this.every.some((one) => one.id === thread.id)
    const sent = this.lines[thread.id]?.filter(isLeaving) ?? []
    const kept = keepThread(thread).catch(() => undefined)
    onceKept(thread.id, (written) => {
      if (written || !this.running.includes(thread.id)) this.over(thread, sent, written)
    })
    if (thread === this.open) rememberOpen(thread.id)
    if (!listed) void kept.then(() => this.refreshHeads())
  }
  private readonly writtenThere = new Set<string>()
  private readonly reading = new Map<string, Promise<Thread | null>>()
  private read(id: string, from: () => Promise<Thread | null>): Promise<Thread | null> {
    const underway = this.reading.get(id)
    if (underway) return underway
    const reading = (async () => {
      let read: Thread | null
      do {
        this.writtenThere.delete(id)
        read = await from().catch(() => null)
      } while (this.writtenThere.has(id))
      this.reading.delete(id)
      return read
    })()
    this.reading.set(id, reading)
    return reading
  }
  private async readAgain(id: string): Promise<void> {
    const held = oneHere(id)
    if (!held && !this.reading.has(id)) this.writtenThere.delete(id)
    if (!held || this.running.includes(id)) return
    const read = await this.read(id, () => storedThread(held.space, id))
    if (isDeleted(id)) return
    if (this.running.includes(id)) {
      if (read) this.writtenThere.add(id)
      return
    }
    if (read) {
      if (this.open === held) this.showAgain(held)
      if (this.watching.has(held)) this.watch(held)
    }
    if (read && held.elsewhere) this.askSoon(id)
    else if (!read && this.queued[id]?.length) this.askSoon()
    else if (read && this.queued[id]?.length) this.next(held)
  }
  heardWritten(id: string): void {
    this.writtenThere.add(id)
    void this.readAgain(id)
    this.headsSoon()
  }
  private readonly headsSoon = whenQuiet(() => void this.refreshHeads(), KEEP_QUIET, KEEP_AT_MOST)
  private askingAgain: ReturnType<typeof setTimeout> | null = null
  private askSoon(id?: string): void {
    this.askingAgain ??= setTimeout(() => this.askAgain(), ANSWER_BEAT)
    if (id)
      void locksWork().then((works) => {
        if (works) this.awaitFreed(id)
      })
  }
  private askAgain(): void {
    this.askingAgain = null
    for (const id of new Set([...Object.keys(this.queued), ...(this.open ? [this.open.id] : [])])) {
      if (!this.live.get(id)?.elsewhere) continue
      this.awaitFreed(id)
      void this.readAgain(id)
    }
  }
  private beat: ReturnType<typeof setInterval> | null = null
  private answersAlive(): void {
    const answering = this.running.flatMap((id) => {
      const thread = this.live.get(id)
      return thread?.answering ? [thread] : []
    })
    if (answering.length) {
      for (const thread of answering) void this.kept(thread)
      return
    }
    if (this.beat !== null) clearInterval(this.beat)
    this.beat = null
  }
  private grew(thread: Thread, part: Part): void {
    if (part.kind === 'tool' && part.state !== 'running' && part.state !== 'asking') {
      this.unkept.delete(thread)
      void this.kept(thread)
      return
    }
    this.unkept.add(thread)
    this.keepSoon()
  }
  keepAnswers(): void {
    this.keepSoon.cancel()
    for (const thread of this.unkept) writing(this.kept(thread))
    this.unkept.clear()
  }
  submit(around: Around): void {
    const text = this.text.trim()
    const chips = this.chips
    if (!text && !chips.length) return
    this.chips = []
    this.taken()
    this.say(this.ensure(), text, chips, around)
  }
  editing = $state<string | null>(null)
  startEdit(turn?: string): void {
    const thread = this.open
    if (!thread || this.answers(thread)) return
    const message = turn ? thread.turns.find((one) => one.id === turn) : lastMessage(thread)
    if (message?.draft) this.editing = message.id
  }
  cancelEdit(): void {
    this.editing = null
  }
  resend(text: string): void {
    const thread = this.open
    const turn = this.editing
    const words = text.trim()
    if (!thread || !turn || !words || this.answers(thread)) return
    this.editing = null
    void editMessage(thread, turn, words, this)
  }
  fill(thread: Thread, text: string): void {
    if (thread === this.open) this.editing = this.changing = null
    if (text.trim()) this.giveBack(thread, queuedWords(text))
  }
  unfill(thread: Thread, text: string): void {
    if (thread === this.open && `${this.text}\n\n`.startsWith(`${text}\n\n`))
      this.text = this.text.slice(text.length + 2)
  }
  taken(): void {
    this.text = ''
  }
  private drain(thread: Thread): void {
    if (this.running.includes(thread.id) || this.live.get(thread.id) !== thread || thread.archived) return
    if (thread !== this.open && !ai.provider(thread.provider)) return
    this.next(thread)
  }
  working(id: string): boolean {
    const answering = this.running.includes(id) || (this.head?.id === id && this.head.elsewhere)
    return (answering || tasks.answering(id)) && this.states.get(id) !== 'needs-input'
  }
  answers(thread: Thread): boolean {
    return this.running.includes(thread.id) || !!thread.elsewhere
  }
  rewind(turn?: string): void {
    const thread = this.open
    if (thread && !this.answers(thread)) openRewind(thread, this, turn)
  }
  readonly switchBranch = (thread: Thread, turn: string, step: number): boolean =>
    !this.answers(thread) && switchBranch(thread, turn, step)
  send(text: string, thread = this.ensure(), once?: Way): void {
    this.say(thread, text, [], this.around?.() ?? { front: null, selection: '' }, once)
  }
  around: (() => Around) | null = null
  private say(thread: Thread, text: string, chips: Mention[], around: Around, once?: Way): void {
    this.choices++
    this.hold(thread.id, false)
    this.enqueue(thread, { ...queuedWords(text), chips, around, ...(once ? { once } : {}) })
    writing(this.keepWaiting())
  }
  private enqueue(thread: Thread, send: Queued): void {
    this.live.set(thread.id, isHere(thread))
    if (this.running.includes(thread.id) || thread.elsewhere) {
      this.line(thread.id, (was) => [...was, send])
      if (thread.elsewhere) void this.readAgain(thread.id)
      return
    }
    void this.run(thread, send)
  }
  turn(thread: Thread, text: string, once?: Once): Promise<Ended> {
    return this.turnWith(thread, text, [], once)
  }
  turnWith(thread: Thread, text: string, attached: readonly Attached[], once?: Once): Promise<Ended> {
    return new Promise((settle) => {
      this.enqueue(thread, {
        id: crypto.randomUUID(),
        text,
        chips: attached.map((one) => ({
          kind: 'words' as const,
          id: one.label,
          label: one.label,
          text: one.text,
        })),
        around: { front: null, selection: '' },
        at: 'next',
        ...(once ? { once } : {}),
        ...(once?.signal ? { signal: once.signal } : {}),
        settle,
      })
    })
  }
  private async run(thread: Thread, given: Queued): Promise<void> {
    const send: Queued = { ...given, at: 'leaving' }
    const { text, chips, around, once, signal } = send
    this.line(thread.id, (was) => {
      const others = was.filter((one) => one.id !== send.id)
      return [...others.filter(isLeaving), send, ...others.filter(isQueued)]
    })
    if (!ai.provider(thread.provider)) {
      const ended = refused(new Error(NO_PROVIDER))
      this.unsent(thread, ended, send)
      this.left(thread, send)
      send.settle?.(ended)
      return
    }
    if (thread === this.open) this.trouble = null
    const sent = { text, attachments: chips.flatMap(({ label, image }) => (image ? [{ label, image }] : [])) }
    const work = async (own: AbortSignal): Promise<Ended> => {
      const stop = () => this.abort(thread.id, 'stop')
      signal?.addEventListener('abort', stop)
      if (signal?.aborted) stop()
      lend(thread, {
        ...(once?.mode ? { mode: once.mode } : {}),
        ...(once?.model ? { model: once.model } : {}),
        ...(once?.effort ? { effort: once.effort } : {}),
      })
      const { front, selection, picked = null } = around
      const ended = await draftOf(text, chips, thread.mode, front, selection, spaceOfThread(thread), picked)
        .then((draft) => this.sendDraft(thread, { id: send.id, ...draft }, own))
        .catch(refused)
      if (readOutside(thread.turns)) ended.outside = true
      signal?.removeEventListener('abort', stop)
      return ended
    }
    const ended = await this.answering(thread, sent, work, send)
    if (!onceKept(thread.id, (written) => this.over(thread, [send], written))) this.left(thread, send)
    if (ended) send.settle?.(ended)
  }
  private async answering(
    thread: Thread,
    sent: Draft | null,
    work: (signal: AbortSignal) => Promise<Ended>,
    send?: Queued,
  ): Promise<Ended | null> {
    const { signal } = this.begin(thread, sent)
    if (!(await this.claimed(thread))) {
      const settle = signal.aborted ? send?.settle : undefined
      this.yielded(thread, settle ? undefined : send)
      settle?.({ stop: 'stopped', turn: null, usage: null })
      return null
    }
    let ended: Ended = { stop: 'end', turn: null, usage: null }
    try {
      ended = await work(signal)
    } finally {
      this.unsent(thread, ended, send)
      await this.ended(thread, signal.aborted, ended, send)
    }
    return ended
  }
  private left(thread: Thread, send: Queued): void {
    this.over(thread, [send], true)
  }
  private over({ id }: Thread, sends: readonly Queued[], written: boolean): void {
    this.line(id, (was) =>
      was.flatMap((one) => {
        if (!sends.includes(one)) return [one]
        return written || one.settle ? [] : [{ ...one, at: 'back' }]
      }),
    )
  }
  private unsent(thread: Thread, { stop, turn, error }: Ended, send?: Queued): void {
    if (stop === 'stopped' || turn || !error) return
    if (thread === this.open) this.trouble = error
    if (send && !send.settle && this.giveBack(thread, send)) this.hold(thread.id)
  }
  private giveBack(thread: Thread, send: Queued): boolean {
    const away = thread !== this.open || !!send.once
    this.left(thread, send)
    if (away) this.queueFirst(thread, [send], true)
    else this.backInField(send)
    return away
  }
  backInField({ text, chips }: { text: string; chips: readonly Mention[] }): void {
    const now = this.text.trim()
    if (text.trim() && now !== text.trim()) this.text = now ? `${text}\n\n${this.text}` : text
    this.chips = [...chips, ...this.chips.filter((one) => !chips.includes(one))]
  }
  private readonly field = crypto.randomUUID()
  waiting(): Waiting[] {
    const { lines, steering, queued, text, chips } = this
    const sends = Object.keys({ ...lines, ...steering }).flatMap((chat) =>
      [...(lines[chat] ?? []).filter(isLeaving), ...(steering[chat] ?? []).map(queuedWords), ...(queued[chat] ?? [])]
        .filter((one) => !one.settle)
        .map(({ id, text, chips, around, once }) => ({ id, chat, text, chips, around, ...(once ? { once } : {}) })),
    )
    const field = { id: this.field, chat: this.head?.id ?? '', text, chips }
    return text.trim() || chips.length ? [...sends, field] : sends
  }
  readonly waitingSoon = afterQuiet(() => writing(this.keepWaiting()), KEEP_QUIET, KEEP_AT_MOST)
  private wordsLeft = false
  private async keepWaiting(): Promise<void> {
    if (this.wordsLeft) await this.wordsBack(this.every)
    const kept = this.waiting().map(({ around, ...one }) => {
      const root = workspace.spaces.find((space) => space.id === this.spaceOf(one.chat))?.root
      return { ...one, chips: chipsMay(one.chips), ...(around ? { around: aroundMay(around, root) } : {}) }
    })
    await keepWaiting(workspace.windowSlot, $state.snapshot(kept))
  }
  private async wordsBack(heads: readonly Listed[]): Promise<string | undefined> {
    let from: string | undefined
    this.wordsLeft = false
    try {
      await workspace.spacesKnown()
      for (const { id, chat, text, chips: held, around, once } of (await takeWaiting(workspace.windowSlot)).reverse()) {
        const chips = held.filter((one) => one.kind !== 'tab')
        const head = heads.find((one) => one.id === chat)
        const said = head && (await threadCopy(head.space, chat).catch(() => null))
        if (said?.turns.some((turn) => turn.draft?.id === id)) continue
        if (around && head) {
          const one: Queued = { id, text, chips, around, ...(once ? { once } : {}), at: 'back' }
          this.line(chat, (was) => [one, ...was])
        } else {
          this.backInField({ text, chips })
          from = chat
        }
      }
      this.waitingSoon()
    } catch (error) {
      this.wordsLeft = true
      log('warn', `ai: what waited to be sent could not be read: ${String(error)}`)
    }
    return from
  }
  private async claimed(thread: Thread): Promise<boolean> {
    const { id } = thread
    await this.closing.get(id)?.catch(() => undefined)
    await this.reading.get(id)
    const won = await claimAnswer(id, () => this.answerLost(id))
    this.step(id, { type: 'claimed' })
    if (won && !this.writtenThere.has(id)) {
      delete thread.elsewhere
      this.move(thread, { type: 'start' })
      unawaited(this.kept(thread))
      return true
    }
    if (won) unclaimAnswer(id)
    else {
      leaveTo(thread)
      this.awaitFreed(id)
    }
    return false
  }
  private answerLost(id: string): void {
    const thread = this.live.get(id)
    if (thread) leaveTo(thread)
    this.abort(id, 'lost')
  }
  private abort(id: string, type: 'stop' | 'lost'): void {
    const life = this.step(id, { type })
    if (!isLive(life)) return
    if (type === 'stop') this.hold(id)
    life.stopper.abort()
  }
  private step(id: string, event: AnswerEvent): Answer | undefined {
    const was = this.lives[id]
    const now = nextAnswer(was, event)
    if (now === was) return was
    this.lives = now ? { ...this.lives, [id]: now } : without(this.lives, id)
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    if (now?.at === 'waiting')
      this.timers.set(
        id,
        setTimeout(() => void this.due(id), now.until + AFTER_RESET - Date.now()),
      )
    return was
  }
  private async due(id: string): Promise<void> {
    const thread = await this.held(id)
    const waiting = () => this.lives[id]?.at === 'waiting'
    if (thread && waiting()) this.retry(undefined, thread)
    if (!waiting()) return
    this.step(id, { type: 'unwait' })
    if (thread) this.move(thread, { type: 'end', stop: 'error', busy: false })
  }
  private readonly awaiting = new Set<string>()
  private awaitFreed(id: string): void {
    if (this.awaiting.has(id)) return
    this.awaiting.add(id)
    void answerFreed(id).then(() => {
      this.awaiting.delete(id)
      void this.readAgain(id)
    })
  }
  private yielded(thread: Thread, send?: Queued): void {
    const { id } = thread
    const was = this.step(id, { type: 'end', until: null })
    takeBack(thread)
    this.unsaid(thread, was, send)
    this.relist()
    if (thread === this.open) this.redraw()
    if (!thread.elsewhere) void this.readAgain(id)
  }
  private unsaid(thread: Thread, was: Answer | undefined, send?: Queued): void {
    if (!isLive(was)) return
    const unkept = this.lines[thread.id]?.filter((one) => one === send) ?? []
    this.queueFirst(thread, [...unkept, ...was.steering.map(queuedWords)], was.stopped)
  }
  private begin(thread: Thread, sent: Draft | null): AbortController {
    const stopper = new AbortController()
    const follows = isNew(thread) && thread.provider === this.providerForNew()?.id
    const was = this.step(thread.id, { type: 'begin', stopper, sent, follows })
    stands(!isLive(was), 'one answer at a time in a chat')
    if (thread === this.open) this.editing = null
    this.live.set(thread.id, isHere(thread))
    this.relist()
    this.move(thread, { type: 'start' })
    return isLive(was) ? was.stopper : stopper
  }
  private readonly closing = new Map<string, Promise<void>>()
  private ended(thread: Thread, stopped: boolean, given: Ended, send?: Queued): Promise<void> {
    const { id } = thread
    takeBack(thread)
    if (given.turn && !stopped) thread.answered = Date.now()
    const ended: Ended = stopped ? { ...given, stop: 'stopped' } : given
    const done: Promise<void> = this.finished(thread, ended, send).finally(() => {
      unclaimAnswer(id)
      if (this.closing.get(id) === done) this.closing.delete(id)
    })
    this.closing.set(id, done)
    this.next(thread)
    return done
  }
  private async finished(thread: Thread, { stop, limit }: Ended, send?: Queued): Promise<void> {
    delete thread.answering
    this.unkept.delete(thread)
    const until = stop === 'error' && limit?.state === 'reached' ? limit.until : null
    const was = this.step(thread.id, { type: 'end', until })
    this.relist()
    this.move(thread, { type: 'end', stop, busy: tasks.of(thread.id).length > 0 })
    const life = isLive(was) ? was : null
    this.unsaid(thread, was, life?.lost && !send?.settle ? send : undefined)
    this.everything = true
    if (thread === this.open) this.redraw()
    if (this.watching.has(thread)) this.drawWatched()
    if (isNew(thread)) {
      if (thread === this.open) {
        this.here(this.space)
        if (life?.follows) this.follow(this.providerForNew())
      }
      return
    }
    await this.kept(thread)
    unclaimAnswer(thread.id)
    if (life?.lost) this.awaitFreed(thread.id)
    if (thread === this.open) rememberOpen(thread.id)
    this.spare(thread)
    await this.refreshHeads()
  }
  private spare(thread: Thread): void {
    const { id } = thread
    if (
      this.live.get(id) !== thread ||
      thread === this.open ||
      this.watching.has(thread) ||
      this.running.includes(id) ||
      this.unkept.has(thread) ||
      this.queued[id]?.length ||
      tasks.of(id).length ||
      onceKept(id, () => this.spare(thread))
    )
      return
    this.live.delete(id)
    this.spared++
  }
  private async sendDraft(
    thread: Thread,
    draft: Draft,
    signal: AbortSignal,
    firstAsked?: number,
    cut = false,
  ): Promise<Ended> {
    if (isDeleted(thread.id) && (await staysDeleted(thread.id))) return { stop: 'stopped', turn: null, usage: null }
    const engine = await this.engineFor(thread)
    if (cut) engine.rewound?.(thread)
    const ended: Ended = { stop: 'end', turn: null, usage: null }
    let askedAt = firstAsked
    await engine.send(
      thread,
      draft,
      (event) => {
        if (event.type === 'turn' && event.turn.role === 'you' && askedAt !== undefined) {
          event.turn.at = askedAt
          askedAt = undefined
        }
        if (event.type === 'turn' && event.turn.role === 'model') ended.turn = event.turn
        else if (event.type === 'usage') ended.usage = ended.usage ? added(ended.usage, event.usage) : event.usage
        else if (event.type === 'limit') ended.limit = event.limit
        else if (event.type === 'done') {
          ended.stop = event.stop
          if (event.error !== undefined) ended.error = event.error
        }
        this.heard(thread, event)
      },
      signal,
    )
    if (ended.turn) ended.turn.took = Date.now() - ended.turn.at
    if (thread.own?.turns) {
      if (ended.stop === 'end' && !signal.aborted) delete thread.own.turns
      else {
        const why = signal.aborted ? null : cutShort(ended)
        if (why) ended.error = why
        ended.turn = null
        engine.rewound?.(thread)
      }
    }
    return ended
  }
  private next(thread: Thread): void {
    if (thread.elsewhere) return
    const first = this.lines[thread.id]?.find((one) => one.at === 'next')
    if (first && first.id !== this.holding) void this.run(thread, first)
  }
  steer(): void {
    const thread = this.open
    const text = this.text.trim()
    if (!text || !thread || !this.running.includes(thread.id)) return
    this.taken()
    this.steerWords(thread, text)
  }
  private steerWords(thread: Thread, text: string): void {
    const provider = ai.provider(thread.provider)
    if (!provider) return
    this.step(thread.id, { type: 'steer', text })
    void engineOf(provider.kind)
      .then((engine) => engine.steer(thread, text))
      .catch(() => false)
      .then((took) => {
        const life = this.lives[thread.id]
        if (!took && this.tookSteered(thread, text))
          this.queueFirst(thread, [queuedWords(text)], isLive(life) && life.stopped)
      })
  }
  private tookSteered(thread: Thread, text: string): boolean {
    const was = this.lives[thread.id]
    this.step(thread.id, { type: 'steered', text })
    return this.lives[thread.id] !== was
  }
  private queueFirst({ id }: Thread, sends: readonly Queued[], back: boolean): void {
    if (!sends.length || isDeleted(id)) return
    const first = sends.map((one): Queued => ({ ...one, at: back ? 'back' : 'next' }))
    this.line(id, (was) => [...first, ...was.filter((one) => !sends.includes(one))])
  }
  private hold(id: string, back = true): void {
    this.line(id, (was) => was.map((one) => (isLeaving(one) ? one : { ...one, at: back ? 'back' : 'next' })))
  }
  private line(id: string, change: (was: readonly Queued[]) => readonly Queued[]): void {
    const was = this.lines[id] ?? []
    const now = change(was)
    if (now.length) this.lines = { ...this.lines, [id]: now }
    else if (was.length) this.lines = without(this.lines, id)
  }
  stop(): void {
    const id = this.open?.id
    if (id) this.stopIn(id)
  }
  closeSession(thread: Thread): void {
    const provider = ai.provider(thread.provider)
    if (!provider) return
    void engineOf(provider.kind)
      .then((engine) => engine.release?.(thread))
      .catch(() => undefined)
  }
  stopIn(id: string): void {
    this.end(id, 'stop')
  }
  get busy(): boolean {
    return !!this.head && this.running.includes(this.head.id)
  }
  get stoppable(): boolean {
    return this.busy || (!!this.head && tasks.answering(this.head.id))
  }
  get canSteer(): boolean {
    const kind = this.provider?.kind
    return this.busy && !!kind && steers(kind)
  }
  private setQueue(list: readonly Queued[]): void {
    if (this.open) this.line(this.open.id, (was) => [...was.filter(isLeaving), ...list])
  }
  get queue(): readonly Queued[] {
    return (this.head && this.queued[this.head.id]) ?? []
  }
  unqueue(id: string): void {
    const held = this.holding === id
    this.queue.find((one) => one.id === id)?.settle?.({ stop: 'stopped', turn: null, usage: null })
    this.setQueue(this.queue.filter((one) => one.id !== id))
    if (held) this.letQueuedGo()
  }
  private changing = $state<string | null>(null)
  holding = $derived(this.queue.some((one) => one.id === this.changing) ? this.changing : null)
  holdQueued(id: string): void {
    if (this.queue.some((one) => one.id === id)) this.changing = id
  }
  changeQueued(id: string, text: string): void {
    const words = text.trim()
    if (!words) {
      this.unqueue(id)
      return
    }
    this.setQueue(this.queue.map((one) => (one.id === id ? { ...one, text: words } : one)))
    this.letQueuedGo()
  }
  letQueuedGo(): void {
    this.changing = null
    const thread = this.open
    if (thread) this.drain(thread)
  }
  steerQueued(id: string): void {
    const one = this.queue.find((each) => each.id === id)
    const thread = this.open
    if (!one || !thread) return
    if (!this.running.includes(thread.id)) {
      void this.run(thread, one)
      return
    }
    this.unqueue(id)
    this.steerWords(thread, one.text)
  }
  moveQueued(from: number, to: number): void {
    const list = this.queue.slice()
    const [moved] = list.splice(from, 1)
    if (!moved) return
    list.splice(Math.max(0, Math.min(to, list.length)), 0, moved)
    this.setQueue(list)
  }
  retry(model?: { provider: string; id: string }, thread = this.open): void {
    if (!thread || this.answers(thread)) return
    if (model) {
      void this.chooseModel(model.provider, model.id, thread).then((switched) => {
        if (switched) this.retry(undefined, thread)
      })
      return
    }
    let at = thread.turns.length - 1
    while (at >= 0 && (thread.turns[at]?.role !== 'you' || thread.turns[at]?.steered)) at--
    const asked = thread.turns[at]
    const draft = asked?.draft
    if (!draft) return
    if (!ai.provider(thread.provider)) {
      if (thread === this.open) this.trouble = NO_PROVIDER
      return
    }
    lend(thread, { turns: thread.turns.slice(0, at) })
    this.everything = true
    this.redraw()
    void this.answering(thread, draft, (signal) => this.sendDraft(thread, draft, signal, asked.at, true).catch(refused))
  }
  retryWith(provider: string, thread = this.open): void {
    const listed = ai.provider(provider)
    if (listed) this.retry({ provider, id: modelFor(listed) }, thread)
  }
  private async engineFor(thread: Thread): Promise<Engine> {
    const asked = thread.provider
    const provider = ai.provider(asked)
    if (!provider) throw new Error(NO_PROVIDER)
    const known = this.models[provider.id] ?? (await this.loadModels(provider).catch(() => []))
    const engine = await engineOf(provider.kind)
    if (thread.provider !== asked) return this.engineFor(thread)
    if (!known.length || known.some((one) => one.id === thread.model)) return engine
    const chosen = modelFor(provider)
    const model = known.find((one) => one.id === chosen) ?? known[0]
    if (!model) return engine
    thread.model = model.id
    thread.effort = within(effortFor(provider.id, model.id), model.efforts)
    thread.usage = { ...thread.usage, window: model.window ?? null }
    return engine
  }
  waitForReset(on: boolean): void {
    const thread = this.open
    if (!thread || !this.resets[thread.id]) return
    this.step(thread.id, { type: on ? 'wait' : 'unwait' })
    this.move(thread, on ? { type: 'wait' } : { type: 'end', stop: 'error', busy: false })
  }
  setMode(mode: Mode, thread = this.open): void {
    rememberMode(mode)
    if (!thread) return
    putFields(thread, { mode })
    this.changedHead(thread)
  }
  nextMode(): void {
    this.setMode(nextMode(this.open?.mode ?? lastMode()))
  }
  async loadModels(provider: Provider): Promise<ModelInfo[]> {
    const held = this.models[provider.id]
    if (held) return held
    let asked = this.asking.get(provider.id)
    if (!asked) {
      asked = engineOf(provider.kind)
        .then((engine) => engine.models(provider))
        .catch(() => [])
      this.asking.set(provider.id, asked)
    }
    const list = await asked
    if (this.asking.get(provider.id) !== asked) return list
    if (list.length) this.models = { ...this.models, [provider.id]: list }
    else this.asking.delete(provider.id)
    return list
  }
  async chooseModel(provider: string, model: string, thread = this.open): Promise<boolean> {
    if (!thread) return false
    const info = this.models[provider]?.find((one) => one.id === model)
    const cost = switchCost(thread.usage, thread, { provider, model, window: info?.window ?? null }, thread.autocompact)
    if (cost && storedText(SWITCH_KEY) !== 'never') {
      const name = info?.name ?? model
      const detail = [
        `The next message sends the whole conversation again: about ${tokens(cost.tokens, region())} more tokens.`,
        ...(cost.compacts ? ['It is too long for this model, so it is compacted first.'] : []),
      ].join(' ')
      const answer = await prompt.chooseTicking({
        title: `Switch to ${name}?`,
        detail,
        options: [
          { id: 'switch', label: 'Switch', primary: true },
          { id: 'cancel', label: 'Cancel', lands: true },
        ],
        tick: "Don't ask again",
      })
      if (answer?.id !== 'switch') return false
      if (answer.ticked) keep(SWITCH_KEY, 'never')
    }
    if (cost?.compacts && (await this.compacted(thread)) === 'stopped') return false
    if (isDeleted(thread.id)) return false
    this.switchModel(thread, provider, model)
    return true
  }
  private switchModel(thread: Thread, provider: string, model: string): void {
    const changed = thread.provider !== provider
    if (changed) this.closeSession(thread)
    rememberModel(provider, model)
    const info = this.models[provider]?.find((one) => one.id === model)
    putFields(thread, { provider, model, effort: within(effortFor(provider, model), info?.efforts ?? ['auto']) })
    if (changed) thread.usage = noUsage(info?.window ?? null)
    else if (info) thread.usage = { ...thread.usage, window: info.window ?? thread.usage.window }
    if (!info?.fast) delete thread.fast
    this.changedHead(thread)
    const listed = ai.provider(provider)
    if (listed) void this.loadModels(listed)
  }
  modelNamed(name: string, thread = this.open): boolean {
    const provider = this.providerOf(thread)
    const list = provider ? (this.models[provider.id] ?? []) : []
    const want = name.toLowerCase()
    const found =
      list.find((one) => one.id.toLowerCase() === want || one.name.toLowerCase() === want) ??
      list.find((one) => one.id.toLowerCase().includes(want) || one.name.toLowerCase().includes(want))
    if (!found || !provider) return false
    void this.chooseModel(provider.id, found.id, thread)
    return true
  }
  setEffort(effort: Effort | 'next', thread = this.open): void {
    const model = thread && this.modelOf(thread)
    if (!model) return
    const level = effort === 'next' ? nextEffort(thread.effort, model.efforts) : within(effort, model.efforts)
    putFields(thread, { effort: level })
    rememberEffort(thread.provider, thread.model, level)
    this.changedHead(thread)
  }
  setFast(on?: boolean): void {
    const thread = this.open
    if (!thread || !this.model?.fast) return
    if (on ?? !thread.fast) thread.fast = true
    else delete thread.fast
    this.changedHead(thread)
  }
  private changedHead(thread: Thread): void {
    if (thread === this.open) this.head = headOf(thread)
    this.relist()
    void this.kept(thread)
  }
  compact(focus?: string): void {
    if (this.open) void this.compacted(this.open, focus)
  }
  async alone(thread: Thread, work: (signal: AbortSignal) => Promise<Stop>): Promise<Stop | undefined> {
    if (this.answers(thread)) return
    const ended = await this.answering(thread, null, async (signal) => {
      const stop = await work(signal).catch((error: unknown) => {
        if (!signal.aborted) throw error
      })
      return { stop: signal.aborted || !stop ? 'stopped' : stop, turn: null, usage: null }
    })
    return ended?.stop
  }
  private async compacted(thread: Thread, focus?: string): Promise<Stop | undefined> {
    if (thread.turns.length && this.providerOf(thread))
      return await this.alone(thread, (signal) => this.compacting(thread, focus, signal))
  }
  private async compacting(thread: Thread, focus: string | undefined, signal: AbortSignal): Promise<Stop> {
    const provider = this.providerOf(thread)
    if (!provider) return 'error'
    const work = engineOf(provider.kind).then(async (engine): Promise<Stop> => {
      if (!signal.aborted) await engine.compact(thread, focus, signal)
      return signal.aborted ? 'stopped' : 'end'
    })
    const stop = await Promise.race([halted<Stop>(signal, 'stopped'), work]).catch((error: unknown): Stop => {
      if (thread === this.open) this.trouble = message(error, 'The model did not answer.')
      return 'error'
    })
    if (stop === 'stopped') thread.turns.push(toldTurn({ kind: 'notice', code: 'stopped', text: '' }))
    return stop
  }
  openContext(): void {
    this.popover = 'context'
  }
  openModels(): void {
    this.popover = 'model'
  }
  toggleFolded(): void {
    this.unfolded = !this.unfolded
  }
  drop(key: string): void {
    if (!this.dropped.includes(key)) this.dropped = [...this.dropped, key]
  }
  async rename(name?: string, id = this.open?.id): Promise<void> {
    const thread = id ? await this.held(id) : null
    if (!thread) return
    const named = name ?? (await prompt.ask({ title: 'Rename', value: thread.title }))
    if (!named?.trim()) return
    thread.title = named.trim()
    this.changedHead(thread)
    unawaited(this.refreshHeads())
  }
  branch(name?: string, from?: string): void {
    const thread = this.open
    const last = from ? thread?.turns.find((one) => one.id === from) : thread?.turns.at(-1)
    if (!thread || !last || (this.answers(thread) && last === thread.turns.at(-1))) return
    const copy = branchThread(thread, last.id, name ?? thread.title)
    this.show(copy)
    this.relist()
    rememberOpen(copy.id)
    void this.kept(copy).then(() => this.refreshHeads())
    this.focus()
  }
  voice(on?: boolean): void {
    void import('./dictate.svelte').then(({ dictation }) => dictation.toggle(on))
  }
  private async held(id: string): Promise<Thread | null> {
    if (!this.live.has(id)) {
      const read = await this.read(id, () => latestThread(this.spaceOf(id), id))
      if (!read || isDeleted(id)) return null
      if (!this.live.has(id)) this.live.set(id, this.settledRead(read))
    }
    return this.live.get(id) ?? null
  }
  async exportThread(): Promise<void> {
    const thread = this.open
    if (!thread?.turns.length) return
    await this.noteFrom(threadMarkdown(thread, 'Untitled'))
  }
  async noteFrom(text: string): Promise<void> {
    const thread = this.open
    if (!thread) return
    const root = workspace.spaces.find((one) => one.id === thread.space)?.root
    const path = root ? await workspace.noteFrom(text, root) : null
    if (path) {
      await workspace.open(path)
      return
    }
    const why = root ? 'you can only read this space' : 'no such space'
    const { hostOf } = await import('../commands/host')
    hostOf(this).line(thread, `Save as a note: ${why}`)
  }
  archive(id = this.open?.id): void {
    void this.setArchived(id, true)
  }
  unarchive(id: string): void {
    void this.setArchived(id, false)
  }
  private async setArchived(id: string | undefined, archived: boolean): Promise<void> {
    if (!id) return
    const thread = await this.held(id)
    if (!thread) return
    this.move(thread, { type: archived ? 'archive' : 'unarchive' })
    if (archived) this.end(thread.id, 'archive')
    await this.kept(thread)
    if (archived && thread === this.open) this.newThread()
    await this.refreshHeads()
  }
  async remove(id = this.open?.id): Promise<void> {
    if (!id) return
    const sure = await prompt.confirm({
      title: 'Delete this chat?',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!sure) return
    const deleting = deleteThread(this.spaceOf(id), id).then(
      () => true,
      () => false,
    )
    this.relist()
    this.abort(id, 'stop')
    if (!(await deleting)) {
      this.relist()
      await this.refreshHeads()
      return
    }
    this.end(id, 'delete')
    this.forgetThread(id)
    await this.refreshHeads()
  }
  heardDeleted(id: string): void {
    this.end(id, 'delete', false)
    this.forgetThread(id)
    this.relist()
  }
  private end(id: string, how: 'stop' | 'archive' | 'delete', tell = true): void {
    this.abort(id, 'stop')
    if (tell) void invoke('agents_stop', { thread: id, gone: how === 'delete' }).catch(() => undefined)
    void import('../helpers/helpers.svelte').then(({ helpers }) => helpers.stopUnder(id))
    if (tell && how !== 'delete') sayStopped(id)
    if (how === 'stop') return
    const thread = this.threadOf(id)
    if (thread) this.closeSession(thread)
    this.step(id, { type: 'forget' })
    if (how === 'archive') return
    for (const one of this.queued[id] ?? []) one.settle?.({ stop: 'stopped', turn: null, usage: null })
    this.line(id, () => [])
  }
  private forgetThread(id: string): void {
    void import('../helpers/helpers.svelte').then(({ helpers }) => helpers.forget(id))
    this.live.delete(id)
    if (this.open?.id === id) this.newThread()
  }
}
export const chat = new Chat()
void import('../helpers/helpers.svelte').then(({ helpers }) => {
  helpers.released = (thread) => chat.closeSession(thread)
})
owes('work', () => {
  for (const done of keepOwed()) writing(done.catch(() => undefined))
})
tasks.watch((id) => chat.worked(id))
panelKeepsUnread()
$effect.root(() => {
  $effect(() => {
    chatsUnread.any = chat.unread.size > 0
  })
  $effect(() => {
    const space = workspace.activeSpaceId ?? ''
    untrack(() => chat.here(space))
  })
  $effect(() => {
    const spaces = workspace.spaces.map((one) => one.id)
    untrack(() => chat.know(spaces))
  })
  $effect(() => {
    const provider = ai.providerFor('ask')
    untrack(() => chat.follow(provider))
  })
  $effect(() => {
    chat.waiting()
    untrack(() => chat.waitingSoon())
  })
})
answerThreadSpaces((id) => chat.threadOf(id)?.space ?? chat.every.find((one) => one.id === id)?.space ?? null)
const answers = (part: Part): boolean => part.kind === 'text' || part.kind === 'tool'
const answerIn = (turns: readonly Turn[] = []): boolean => {
  const asked = turns.map((one) => one.role === 'you' && !one.steered).lastIndexOf(true)
  return turns.slice(asked + 1).some((one) => one.parts.some(answers))
}
function refused(error: unknown): Ended {
  return { stop: 'error', error: message(error, 'The model did not answer.'), turn: null, usage: null }
}
function cutShort({ stop, turn }: Ended): string | null {
  if (stop !== 'max_tokens' && stop !== 'steps' && stop !== 'refusal') return null
  const said = turn?.parts.flatMap((one) => (one.kind === 'notice' && one.code === stop ? one.text : [])).join('')
  return noticeWords({ code: stop, text: said ?? '' })
}
function stillAsking(thread: Thread, turn: string): boolean {
  const parts = thread.turns.find((one) => one.id === turn)?.parts ?? []
  return parts.some((part) => part.kind === 'tool' && part.state === 'asking')
}
function spaceOfThread(thread: Thread): { id: string; root: string } | null {
  return workspace.spaces.find((one) => one.id === thread.space) ?? workspace.activeSpace ?? null
}
