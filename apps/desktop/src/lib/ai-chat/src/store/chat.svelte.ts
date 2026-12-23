import { untrack } from 'svelte'
import { answerThreadSpaces } from '../../../automation/src/api'
import {
  region,
  without,
  forget,
  keep,
  keepJson,
  stored,
  storedText,
  afterQuiet,
  whenQuiet,
  inTurn,
  invoke,
  locksWork,
  onceAFrame,
} from '../../../platform/src/api'
import { unawaited } from '@orden/contracts'
import { message, prompt } from '../../../ui-kit/src/api'
import { owes, writing } from '../../../parting/src/api'
import { workspace, agentMarks } from '../../../workspace/src/api'
import { unlisted } from '../chat/catalogue'
import { nextEffort, within } from '../chat/effort'
import {
  answerFreed,
  branchThread,
  chatsOf,
  claimAnswer,
  deleteThread,
  findParents,
  headOf as listedHeadOf,
  unreadOf,
  wordsOf,
  isDeleted,
  staysDeleted,
  keepOwed,
  keepThread,
  latestThread,
  lend,
  listEveryThread,
  type Listed,
  newThread,
  onceKept,
  otherWindowDeleted,
  otherWindowStopped,
  otherWindowWrote,
  owedThread,
  paid,
  putFields,
  sayStopped,
  storedThread,
  takeBack,
  unclaimAnswer,
  writeThread,
} from '../chat/threads'
import {
  type Draft,
  type Effort,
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
import { readOutside } from '../chat/transcript'
import { draftOf, type Front, type Picked } from './gather'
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
import type { Attached, Ended, Once, Panel } from '../commands/types'
import { engineOf } from './setup'
import { snapshot } from './snapshot'
import { tokens } from './numbers'
import { switchCost } from '../switch-cost'
import { editMessage, lastMessage, openRewind } from '../review/index'

const AFTER_RESET = 30_000
const KEEP_QUIET = 1_000
const KEEP_AT_MOST = 3_000
const ANSWER_BEAT = 30_000
export interface Queued {
  id: string
  text: string
  chips: Mention[]
  around: Around
  once?: Once
  settle?: (ended: Ended) => void
}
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
export interface Around {
  front: Front | null
  selection: string
  picked?: Picked | null
}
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
    kept: thread.turns.length > 0,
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
  running = $state.raw<readonly string[]>([])
  pending = $state.raw<Record<string, Draft>>({})
  queued = $state.raw<Record<string, Queued[]>>({})
  steering = $state.raw<Record<string, string[]>>({})
  trouble = $state<string | null>(null)
  resets = $state.raw<Record<string, { until: number; waiting: boolean }>>({})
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
  private stoppers = new Map<string, AbortController>()
  private following = new Set<string>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private changed = new Set<string>()
  private unpended = new Set<string>()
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
    const id = this.head?.provider
    return (id ? ai.provider(id) : null) ?? this.providerForNew()
  }
  get model(): ModelInfo | null {
    const head = this.head
    const provider = this.provider
    if (!head || !provider) return null
    return this.models[provider.id]?.find((one) => one.id === head.model) ?? unlisted(provider, head.model)
  }
  know(spaces: readonly string[]): void {
    if (this.started && spaces.length === this.spaces.length && spaces.every((one, at) => one === this.spaces[at]))
      return
    this.spaces = [...spaces]
    if (this.started) {
      void this.arrive(false)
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
    void this.arrive(true)
  }
  here(space: string): void {
    this.space = space
    const open = this.open
    if (!open || open.turns.length || !space || open.space === space) return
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
  private async arrive(opening: boolean): Promise<void> {
    const spaces = this.spaces
    for (const space of spaces) await this.adoptOldAsk(space)
    const read = await this.listed(spaces)
    if (this.spaces !== spaces) return
    this.every = this.merged(read)
    const heads = this.every
    unawaited(this.findParentsOnce(spaces))
    if (!opening) return
    const { last, before } = lastOpen()
    const id =
      heads.find((one) => one.id === last)?.id ?? heads.find((one) => before.includes(one.id) && !one.archived)?.id
    const open = this.open
    if (id && !open?.turns.length && !(open && this.running.includes(open.id))) await this.openThread(id, false)
  }
  private async adoptOldAsk(space: string): Promise<void> {
    const left = () => oldSpaces(stored(OLD_KEY))
    const adopt = async () => {
      const old = left()[space]
      const provider = this.providerForNew()
      if (old === undefined || !provider) return
      const thread = threadFromAsk(old, space, provider.id, provider.model)
      if (thread) await writeThread({ ...thread, id: `ask-${space}` })
      const rest = without(left(), space)
      if (Object.keys(rest).length) keepJson(OLD_KEY, { spaces: rest })
      else forget(OLD_KEY)
    }
    if (left()[space] !== undefined) await inTurn(() => OLD_KEY, adopt, ANSWER_BEAT).catch(() => undefined)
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
      const listed = thread.turns.length > 0 || this.running.includes(thread.id)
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
  private settledRead(thread: Thread | null): Thread | null {
    if (thread) {
      const { state } = this.settled(thread)
      if (state !== undefined) thread.state = state
    }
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
    if (thread.turns.length && !this.unclaimed.has(thread.id)) void keepThread(thread).catch(() => undefined)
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
    await keepThread(thread).catch(() => undefined)
  }
  private async findParentsOnce(spaces: readonly string[]): Promise<void> {
    let wrote = 0
    for (const space of spaces) {
      const key = `${PARENTS_KEY}:${space}`
      if (!space || stored(key) === true) continue
      try {
        wrote += await findParents(space)
        keepJson(key, true)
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
    if (!thread || thread.turns.length || !provider || thread.provider === provider.id) return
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
    if (left) this.holding = null
    const before = this.open
    this.open = thread
    this.live.set(thread.id, thread)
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
  private showAgain(fresh: Thread): void {
    const was = new Map(this.turns.map((one) => [one.id, JSON.stringify(one)]))
    for (const turn of fresh.turns) {
      if (was.get(turn.id) !== JSON.stringify(turn)) this.changed.add(turn.id)
    }
    this.open = fresh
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
    if (open && !open.turns.length && !this.running.includes(open.id) && !this.queued[open.id]?.length) {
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
    this.live.set(thread.id, thread)
    return { thread, ended: this.sendIn(thread, text, chips, around) }
  }
  sendIn(thread: Thread, text: string, chips: Mention[], around: Around): Promise<Ended> {
    return new Promise((settle) => {
      this.enqueue(thread, { id: crypto.randomUUID(), text, chips, around, settle })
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
    this.live.set(thread.id, thread)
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
    this.live.set(thread.id, thread)
    this.relist()
    if (thread === this.open) {
      this.everything = true
      this.draw()
    }
    if (thread.turns.length) void keepThread(thread).catch(() => undefined)
  }
  answered(thread: Thread): void {
    thread.answered = Date.now()
    this.live.set(thread.id, thread)
    this.relist()
    if (thread.turns.length) void keepThread(thread).catch(() => undefined)
  }
  async saw(id: string): Promise<void> {
    const thread = this.threadOf(id) ?? (await this.held(id))
    if (!thread) return
    const seen = Date.now()
    thread.seen = seen
    this.relist()
    if (thread.turns.length) await keepThread(thread).catch(() => undefined)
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
    for (const id of this.unpended) this.pending = without(this.pending, id)
    this.unpended.clear()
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
        delete thread.own?.turns
        if (event.turn.steered) this.tookSteered(thread, event.turn.draft?.text ?? '')
        else if (thread === this.open) this.unpended.add(thread.id)
        else this.pending = without(this.pending, thread.id)
      } else {
        this.answeringIn(thread, event.turn)
      }
    } else if (event.type === 'part') {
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
    delete thread.elsewhere
    this.beat ??= setInterval(() => this.answersAlive(), ANSWER_BEAT)
    this.unkept.delete(thread)
    const listed = this.every.some((one) => one.id === thread.id)
    const kept = keepThread(thread).catch(() => undefined)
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
    const held = this.live.get(id)
    if (!held && !this.reading.has(id)) this.writtenThere.delete(id)
    if (!held || this.running.includes(id)) return
    let fresh = await this.read(id, () => storedThread(held.space, id))
    if (this.live.get(id) !== held) return
    if (this.running.includes(id)) {
      if (fresh) this.writtenThere.add(id)
      return
    }
    if (fresh) fresh = this.newer(fresh)
    if (fresh) {
      this.live.set(id, fresh)
      if (this.open === held) this.showAgain(fresh)
      if (this.watching.delete(held)) this.watch(fresh)
    }
    if (fresh?.elsewhere) this.askSoon(id)
    else if (!fresh && this.queued[id]?.length) this.askSoon()
    else if (fresh && this.queued[id]?.length) this.next(fresh)
  }
  private newer(stored: Thread): Thread {
    const owed = owedThread(stored.id)
    if (!owed) return stored
    if (!stored.turns.every((turn) => owed.turns.some((one) => one.id === turn.id))) {
      paid(stored.id)
      return stored
    }
    if (stored.elsewhere) owed.elsewhere = true
    else delete owed.elsewhere
    return owed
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
      for (const thread of answering) void keepThread(thread).catch(() => undefined)
      return
    }
    if (this.beat !== null) clearInterval(this.beat)
    this.beat = null
  }
  private grew(thread: Thread, part: Part): void {
    if (part.kind === 'tool' && part.state !== 'running' && part.state !== 'asking') {
      this.unkept.delete(thread)
      void keepThread(thread).catch(() => undefined)
      return
    }
    this.unkept.add(thread)
    this.keepSoon()
  }
  keepAnswers(): void {
    this.keepSoon.cancel()
    for (const thread of this.unkept) writing(keepThread(thread).catch(() => undefined))
    this.unkept.clear()
  }
  submit(around: Around): void {
    const text = this.text.trim()
    const chips = this.chips
    if (!text && !chips.length) return
    this.chips = []
    this.taken()
    this.say(text, chips, around)
  }
  editing = $state<string | null>(null)
  private owed = new Set<string>()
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
  release(): void {
    this.editing = null
    this.holding = null
    this.taken()
  }
  taken(): void {
    this.text = ''
  }
  private drain(thread: Thread): void {
    if (!this.owed.has(thread.id) || this.running.includes(thread.id)) return
    this.owed.delete(thread.id)
    if (this.live.get(thread.id) !== thread || thread.archived) return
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
  send(text: string): void {
    this.say(text, [], this.around?.() ?? { front: null, selection: '' })
  }
  around: (() => Around) | null = null
  private say(text: string, chips: Mention[], around: Around): void {
    const thread = this.ensure()
    this.choices++
    this.enqueue(thread, { id: crypto.randomUUID(), text, chips, around })
  }
  private enqueue(thread: Thread, send: Queued): void {
    this.live.set(thread.id, thread)
    if (this.running.includes(thread.id) || thread.elsewhere) {
      this.queued = { ...this.queued, [thread.id]: [...(this.queued[thread.id] ?? []), send] }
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
        ...(once ? { once } : {}),
        settle,
      })
    })
  }
  private async run(thread: Thread, send: Queued): Promise<void> {
    const { text, chips, around, once } = send
    const provider = ai.provider(thread.provider)
    let held = false
    const failed = (words: string): Ended => {
      if (thread === this.open) this.trouble = words
      if (!send.settle) held = this.giveBack(thread, send) === 'queued'
      return { stop: 'error', error: words, turn: null, usage: null }
    }
    if (!provider) {
      const ended = failed('Add an AI provider in Settings first.')
      send.settle?.(ended)
      return
    }
    if (thread === this.open) this.trouble = null
    const stopper = this.begin(thread, {
      text,
      attachments: chips.flatMap(({ label, image }) => (image ? [{ label, image }] : [])),
    })
    if (!(await this.claimed(thread))) {
      this.yielded(thread, send)
      return
    }
    const stop = () => stopper.abort()
    once?.signal?.addEventListener('abort', stop)
    if (once?.signal?.aborted) stop()
    lend(thread, {
      ...(once?.mode ? { mode: once.mode } : {}),
      ...(once?.model ? { model: once.model } : {}),
      ...(once?.effort ? { effort: once.effort } : {}),
    })
    let ended: Ended = { stop: 'error', turn: null, usage: null }
    try {
      const draft: Draft = await draftOf(
        text,
        chips,
        thread.mode,
        around.front,
        around.selection,
        spaceOfThread(thread),
        around.picked ?? null,
      )
      ended = await this.sendDraft(thread, provider, draft, stopper)
      if (readOutside(thread.turns)) ended = { ...ended, outside: true }
    } catch (error) {
      ended = failed(message(error, 'The model did not answer.'))
    } finally {
      once?.signal?.removeEventListener('abort', stop)
      takeBack(thread)
      const onward = !stopper.signal.aborted
      await this.finish(thread, onward, onward ? ended.stop : 'stopped', onward && !held)
    }
    send.settle?.(ended)
  }
  private giveBack(thread: Thread, send: Queued): 'composer' | 'queued' {
    if (thread !== this.open) {
      this.queued = { ...this.queued, [thread.id]: [send, ...(this.queued[thread.id] ?? [])] }
      return 'queued'
    }
    const now = this.text.trim()
    if (now !== send.text.trim()) this.text = now ? `${send.text}\n\n${this.text}` : send.text
    this.chips = [...send.chips, ...this.chips.filter((one) => !send.chips.includes(one))]
    return 'composer'
  }
  private readonly unclaimed = new Set<string>()
  private async claimed(thread: Thread): Promise<boolean> {
    const { id } = thread
    await this.closing.get(id)?.catch(() => undefined)
    await this.reading.get(id)
    const won = await claimAnswer(id, () => this.answerLost(id))
    this.unclaimed.delete(id)
    if (won && !this.writtenThere.has(id)) {
      if (thread.turns.length) unawaited(keepThread(thread).catch(() => undefined))
      return true
    }
    if (won) unclaimAnswer(id)
    else {
      thread.elsewhere = true
      this.awaitFreed(id)
    }
    return false
  }
  private readonly lost = new Set<string>()
  private answerLost(id: string): void {
    const thread = this.live.get(id)
    if (thread) thread.elsewhere = true
    this.lost.add(id)
    this.stoppers.get(id)?.abort()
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
    this.stoppers.delete(id)
    this.running = this.running.filter((one) => one !== id)
    this.pending = without(this.pending, id)
    this.following.delete(id)
    if (send) this.queued = { ...this.queued, [id]: [send, ...(this.queued[id] ?? [])] }
    this.relist()
    if (thread === this.open) this.redraw()
    if (!thread.elsewhere) void this.readAgain(id)
  }
  private begin(thread: Thread, sent?: Draft): AbortController {
    const stopper = new AbortController()
    this.unclaimed.add(thread.id)
    this.unwait(thread.id)
    this.owed.delete(thread.id)
    this.stoppers.set(thread.id, stopper)
    if (!thread.turns.length && thread.provider === this.providerForNew()?.id) this.following.add(thread.id)
    this.running = [...this.running, thread.id]
    if (thread === this.open) this.editing = null
    this.unpended.delete(thread.id)
    if (sent) this.pending = { ...this.pending, [thread.id]: sent }
    this.live.set(thread.id, thread)
    this.relist()
    this.move(thread, { type: 'start' })
    return stopper
  }
  private readonly closing = new Map<string, Promise<void>>()
  private finish(thread: Thread, replied: boolean, stop: Stop, onward: boolean): Promise<void> {
    const { id } = thread
    const done: Promise<void> = this.finished(thread, replied, stop).finally(() => {
      unclaimAnswer(id)
      if (this.closing.get(id) === done) this.closing.delete(id)
    })
    this.closing.set(id, done)
    if (onward) this.next(thread)
    return done
  }
  private async finished(thread: Thread, replied: boolean, stop: Stop): Promise<void> {
    if (replied && thread.turns.at(-1)?.role === 'model') thread.answered = Date.now()
    delete thread.answering
    this.unkept.delete(thread)
    this.stoppers.delete(thread.id)
    this.running = this.running.filter((one) => one !== thread.id)
    this.relist()
    this.move(thread, { type: 'end', stop, busy: tasks.of(thread.id).length > 0 })
    this.pending = without(this.pending, thread.id)
    const untaken = this.steering[thread.id] ?? []
    this.steering = without(this.steering, thread.id)
    this.queueFirst(thread, untaken)
    const followed = this.following.delete(thread.id)
    this.everything = true
    if (thread === this.open) this.redraw()
    if (this.watching.has(thread)) this.drawWatched()
    if (!thread.turns.length) {
      if (thread === this.open) {
        this.here(this.space)
        if (followed) this.follow(this.providerForNew())
      }
      return
    }
    await keepThread(thread).catch(() => undefined)
    unclaimAnswer(thread.id)
    if (this.lost.delete(thread.id)) this.awaitFreed(thread.id)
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
      this.stoppers.has(id) ||
      this.unkept.has(thread) ||
      this.queued[id]?.length ||
      onceKept(id, () => this.spare(thread))
    )
      return
    this.live.delete(id)
    this.spared++
  }
  private async ended(thread: Thread, stopper: AbortController, replied = false, stop: Stop = 'end'): Promise<void> {
    const onward = !stopper.signal.aborted
    await this.finish(thread, replied && onward, onward ? stop : 'stopped', onward)
  }
  private async sendDraft(
    thread: Thread,
    provider: Provider,
    draft: Draft,
    stopper: AbortController,
    firstAsked?: number,
    cut = false,
  ): Promise<Ended> {
    if (isDeleted(thread.id) && (await staysDeleted(thread.id))) return { stop: 'stopped', turn: null, usage: null }
    await this.fitModel(thread, provider)
    const engine = await engineOf(provider.kind)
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
      stopper.signal,
    )
    if (ended.turn) ended.turn.took = Date.now() - ended.turn.at
    if (ended.stop === 'error' && ended.limit?.state === 'reached' && ended.limit.until !== null)
      this.resets = { ...this.resets, [thread.id]: { until: ended.limit.until, waiting: false } }
    if (ended.stop === 'error' && !ended.turn && ended.error) throw new Error(ended.error)
    return ended
  }
  private next(thread: Thread): void {
    const [first, ...rest] = this.queued[thread.id] ?? []
    if (!first || first.id === this.holding) {
      if (first) this.owed.add(thread.id)
      return
    }
    this.queued = { ...this.queued, [thread.id]: rest }
    void this.run(thread, first)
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
    this.steering = { ...this.steering, [thread.id]: [...(this.steering[thread.id] ?? []), text] }
    void engineOf(provider.kind)
      .then((engine) => engine.steer(thread, text))
      .catch(() => false)
      .then((took) => {
        if (!took && this.tookSteered(thread, text)) this.queueFirst(thread, [text])
      })
  }
  private tookSteered(thread: Thread, text: string): boolean {
    const list = this.steering[thread.id] ?? []
    const at = list.indexOf(text)
    if (at < 0) return false
    const left = list.slice()
    left.splice(at, 1)
    this.steering = { ...this.steering, [thread.id]: left }
    return true
  }
  private queueFirst(thread: Thread, texts: readonly string[]): void {
    if (!texts.length || isDeleted(thread.id)) return
    const sends: Queued[] = texts.map((text) => ({
      id: crypto.randomUUID(),
      text,
      chips: [],
      around: { front: null, selection: '' },
    }))
    this.queued = { ...this.queued, [thread.id]: [...sends, ...(this.queued[thread.id] ?? [])] }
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
  private setQueue(list: Queued[]): void {
    const id = this.open?.id
    if (id) this.queued = { ...this.queued, [id]: list }
  }
  get queue(): Queued[] {
    const id = this.head?.id
    return id ? (this.queued[id] ?? []) : []
  }
  unqueue(id: string): void {
    this.queue.find((one) => one.id === id)?.settle?.({ stop: 'stopped', turn: null, usage: null })
    this.setQueue(this.queue.filter((one) => one.id !== id))
    if (this.holding === id) this.letQueuedGo()
  }
  holding = $state<string | null>(null)
  holdQueued(id: string): void {
    if (this.queue.some((one) => one.id === id)) this.holding = id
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
    this.holding = null
    const thread = this.open
    if (thread) this.drain(thread)
  }
  steerQueued(id: string): void {
    const one = this.queue.find((each) => each.id === id)
    const thread = this.open
    if (!one || !thread) return
    if (!this.running.includes(thread.id)) {
      this.setQueue(this.queue.filter((each) => each.id !== id))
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
      void this.chooseModel(model.provider, model.id).then((switched) => {
        if (switched) this.retry(undefined, thread)
      })
      return
    }
    let at = thread.turns.length - 1
    while (at >= 0 && (thread.turns[at]?.role !== 'you' || thread.turns[at]?.steered)) at--
    const asked = thread.turns[at]
    const draft = asked?.draft
    if (!draft) return
    const provider = ai.provider(thread.provider)
    if (!provider) {
      if (thread === this.open) this.trouble = 'Add an AI provider in Settings first.'
      return
    }
    lend(thread, { turns: thread.turns.slice(0, at) })
    this.everything = true
    this.redraw()
    const stopper = this.begin(thread, draft)
    void this.claimed(thread).then((won) => {
      if (won) {
        this.retried(thread, provider, draft, stopper, asked.at)
        return
      }
      takeBack(thread)
      this.yielded(thread)
    })
  }
  private retried(thread: Thread, provider: Provider, draft: Draft, stopper: AbortController, askedAt: number): void {
    let stop: Stop = 'end'
    void this.sendDraft(thread, provider, draft, stopper, askedAt, true)
      .then((ended) => (stop = ended.stop))
      .catch((error: unknown) => {
        stop = 'error'
        if (thread === this.open) this.trouble = message(error, 'The model did not answer.')
      })
      .finally(() => {
        takeBack(thread)
        void this.ended(thread, stopper, true, stop)
      })
  }
  retryWith(provider: string, thread = this.open): void {
    const listed = ai.provider(provider)
    if (listed) this.retry({ provider, id: modelFor(listed) }, thread)
  }
  private async fitModel(thread: Thread, provider: Provider): Promise<void> {
    const known = this.models[provider.id] ?? (await this.loadModels(provider).catch(() => []))
    if (!known.length || known.some((one) => one.id === thread.model)) return
    const chosen = modelFor(provider)
    const model = known.find((one) => one.id === chosen) ?? known[0]
    if (!model) return
    thread.model = model.id
    thread.effort = within(effortFor(provider.id, model.id), model.efforts)
    thread.usage = { ...thread.usage, window: model.window ?? null }
  }
  waitForReset(on: boolean): void {
    const thread = this.open
    const reset = thread && this.resets[thread.id]
    if (!thread || !reset) return
    clearTimeout(this.timers.get(thread.id))
    this.resets = { ...this.resets, [thread.id]: { until: reset.until, waiting: on } }
    this.move(thread, on ? { type: 'wait' } : { type: 'end', stop: 'error', busy: false })
    if (!on) return
    const after = reset.until + AFTER_RESET - Date.now()
    this.timers.set(
      thread.id,
      setTimeout(() => this.retry(undefined, thread), after),
    )
  }
  private unwait(id: string): void {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    this.resets = without(this.resets, id)
  }
  setMode(mode: Mode): void {
    const thread = this.open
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
  async chooseModel(provider: string, model: string): Promise<boolean> {
    const thread = this.open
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
    if (cost?.compacts && this.open === thread && (await this.compacted()) === 'stopped') return false
    if (this.open !== thread) return false
    this.switchModel(provider, model)
    return true
  }
  private switchModel(provider: string, model: string): void {
    const thread = this.open
    if (!thread) return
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
  modelNamed(name: string): boolean {
    const provider = this.provider
    const list = provider ? (this.models[provider.id] ?? []) : []
    const want = name.toLowerCase()
    const found =
      list.find((one) => one.id.toLowerCase() === want || one.name.toLowerCase() === want) ??
      list.find((one) => one.id.toLowerCase().includes(want) || one.name.toLowerCase().includes(want))
    if (!found || !provider) return false
    void this.chooseModel(provider.id, found.id)
    return true
  }
  setEffort(effort: Effort | 'next'): void {
    const thread = this.open
    const model = this.model
    if (!thread || !model) return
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
    if (thread.turns.length) void keepThread(thread).catch(() => undefined)
  }
  compact(focus?: string): void {
    void this.compacted(focus)
  }
  private async compacted(focus?: string): Promise<Stop | undefined> {
    const thread = this.open
    const provider = this.provider
    if (!thread?.turns.length || !provider || this.answers(thread)) return
    const stopper = this.begin(thread)
    if (!(await this.claimed(thread))) {
      this.yielded(thread)
      return
    }
    const { signal } = stopper
    const halted = new Promise<Stop>((resolve) => {
      if (signal.aborted) resolve('stopped')
      signal.addEventListener('abort', () => resolve('stopped'), { once: true })
    })
    const work = engineOf(provider.kind).then(async (engine): Promise<Stop> => {
      if (!signal.aborted) await engine.compact(thread, focus, signal)
      return signal.aborted ? 'stopped' : 'end'
    })
    const stop = await Promise.race([halted, work]).catch((error: unknown): Stop => {
      if (thread === this.open) this.trouble = message(error, 'The model did not answer.')
      return 'error'
    })
    if (stop === 'stopped')
      thread.turns.push({
        id: crypto.randomUUID(),
        role: 'model',
        at: Date.now(),
        parts: [{ kind: 'notice', code: 'stopped', text: '' }],
      })
    await this.ended(thread, stopper, false, stop)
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
    void keepThread(copy)
      .catch(() => undefined)
      .then(() => this.refreshHeads())
    this.focus()
  }
  continueFrom(turns: readonly { role: 'you' | 'model'; text: string }[], space: string): void {
    const provider = this.providerForNew()
    const thread = threadFromAsk(turns, space, provider?.id ?? '', provider?.model ?? '')
    if (!thread) return
    thread.mode = lastMode()
    this.adopt(thread, true)
    rememberOpen(thread.id)
    this.focus()
  }
  voice(on?: boolean): void {
    void import('./dictate.svelte').then(({ dictation }) => dictation.toggle(on))
  }
  private async held(id: string): Promise<Thread | null> {
    const live = this.live.get(id)
    if (live) return live
    const read = this.settledRead(await this.read(id, () => latestThread(this.spaceOf(id), id)))
    if (read && !isDeleted(id)) {
      const now = this.live.get(id)
      if (now) return now
      this.live.set(id, read)
    }
    return read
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
    await keepThread(thread).catch(() => undefined)
    if (archived && thread === this.open) this.newThread()
    await this.refreshHeads()
  }
  private forgetEdit(id: string): void {
    this.owed.delete(id)
    if (this.queued[id]?.some((one) => one.id === this.holding)) this.holding = null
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
    this.stoppers.get(id)?.abort()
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
    this.stoppers.get(id)?.abort()
    if (tell) void invoke('agents_stop', { thread: id, gone: how === 'delete' }).catch(() => undefined)
    void import('../helpers/helpers.svelte').then(({ helpers }) => helpers.stopUnder(id))
    if (tell && how !== 'delete') sayStopped(id)
    if (how === 'stop') return
    const thread = this.threadOf(id)
    if (thread) this.closeSession(thread)
    this.unwait(id)
    this.forgetEdit(id)
    if (how === 'archive') return
    for (const one of this.queued[id] ?? []) one.settle?.({ stop: 'stopped', turn: null, usage: null })
    this.queued = without(this.queued, id)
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
})
answerThreadSpaces((id) => chat.threadOf(id)?.space ?? chat.every.find((one) => one.id === id)?.space ?? null)
function stillAsking(thread: Thread, turn: string): boolean {
  const parts = thread.turns.find((one) => one.id === turn)?.parts ?? []
  return parts.some((part) => part.kind === 'tool' && part.state === 'asking')
}
function spaceOfThread(thread: Thread): { id: string; root: string } | null {
  return workspace.spaces.find((one) => one.id === thread.space) ?? workspace.activeSpace ?? null
}
