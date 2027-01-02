import { untrack } from 'svelte'
import { account } from '../../../accounts/src/api'
import type { Ask } from '../../../agent-protocol/src/api'
import { answerThreadSpaces } from '../../../automation/src/api'
import { wroteWithAi } from '../../../history/src/api'
import { afterQuiet, atMoment, found, whenQuiet, windows, invoke, onceAFrame, log } from '../../../platform/src/api'
import { onceLoaded, unawaited, pressLoaded } from '@orden/contracts'
import { prompt } from '../../../ui-kit/src/api'
import { owes, writing } from '../../../parting/src/api'
import { workspace, agentMarks } from '../../../workspace/src/api'
import { answerFreed, goalFreed, waitsHere } from '../chat/claims'
import { until } from '../chat/stopping'
import { chosenIn } from '../chat/thread-file'
import {
  answerIn,
  askedIn,
  branchThread,
  deleteThread,
  isDeleted,
  isHere,
  isNew,
  staysDeleted,
  keepOwed,
  keepThread,
  hold,
  latestThread,
  leaveTo,
  lend,
  newThread,
  onceKept,
  hearDeleted,
  otherWindowStopped,
  otherWindowWrote,
  oneHere,
  putFields,
  sayStopped,
  storedThread,
  take,
  renewals,
  takeBack,
} from '../chat/threads'
import {
  type Draft,
  type Effort,
  type Engine,
  type EngineEvent,
  FIRST_MODE,
  type Mode,
  type ModelInfo,
  type NoticeCode,
  type Stop,
  type Thread,
  type Turn,
  nextMode,
  ai,
  type Move,
  movedTo,
  onMoves,
  present,
  stateAfter,
  steers,
  type Provider,
} from '../../../ai-providers/src/api'
import { NOTHING_TO_COMPACT } from '../chat/notices'
import { noUsage } from '../chat/usage'
import { tasks } from '../commands/tasks.svelte'
import { side } from '../quick.svelte'
import { chatsUnread, panelKeepsUnread } from '../unread.svelte'
import { threadMarkdown } from './export'
import { compactThread, readOutside, toldTurn } from '../chat/transcript'
import { type Chat as Register, dropped, type Running, saidNow, type Turn as At, type Word } from '../chat/turn'
import { turns } from '../chat/turns.svelte'
import { adoptFormer, adoptOldAsk } from './adopted'
import { ANSWER_BEAT, AnswerWrites, KEEP_AT_MOST, KEEP_QUIET } from './answer-writes'
import { type Around, draftOf } from './gather'
import { Listing } from './listing.svelte'
import type { Mention } from './mentions'
import { effortFor, lastMode, lastOpen, modelFor, rememberMode, rememberOpen } from './prefs'
import type { Among, Attached, Ended, Once, Panel, Way } from '../commands/types'
import { Edits } from './edits.svelte'
import { cutShort, endedAfter, endedBy, fell, hasAnswer, isSaid } from './ended'
import { type Head, headOf } from './head'
import { Models, providerForNew, providerOf } from './models.svelte'
import { Reads } from './reads'
import { engineOf } from './setup'
import { snapshot } from './snapshot'
import { keepWaiting, leaveWaiting, type Waiting } from './waiting'
import { loadSlots } from '../../../session/src/api'
import { mayBeKept, wordsBack } from './words-back'
import { maySwitch, switchCost } from '../switch-cost'
import { checkpoints } from '../review/changes'
import { editMessage, openRewind, switchBranch } from '../review/index'

const dictating = onceLoaded(() => import('./dictate.svelte'))
const AFTER_RESET = 30_000
const NO_PROVIDER = 'Add an AI provider in Settings first.'
export type ChatHost = string
interface Watched {
  turns: readonly Turn[]
  answer: string | null
}
const drawnOf = (thread: Thread): Watched => ({ turns: [...thread.turns], answer: answerIn(thread) })
class Chat implements Panel {
  head = $state.raw<Head | null>(null)
  turns = $state.raw<Turn[]>([])
  private readonly live = new Map<string, Thread>()
  private readonly list = new Listing(this.live)
  every = $derived(this.list.every)
  heads = $derived(this.list.heads)
  unread = $derived(this.list.unread)
  states = $derived(this.list.states)
  running = $derived(turns.running)
  pending = $derived(turns.pending)
  resets = $derived(turns.resets)
  queued = $derived(turns.queued)
  steering = $derived(turns.steering)
  trouble = $state<string | null>(null)
  text = $state('')
  chips = $state.raw<Mention[]>([])
  dropped = $state.raw<readonly string[]>([])
  listing = $state(false)
  popover = $state<'model' | 'context' | null>(null)
  unfolded = $state(false)
  readonly known = new Models()
  models = $derived(this.known.by)
  focusAsked = $state(0)
  host = $state<ChatHost>('side')
  private space = ''
  private started = false
  private open: Thread | null = null
  private changed = new Set<string>()
  private everything = false
  private readonly draw = onceAFrame(() => this.redraw())
  constructor() {
    turns.drive = (id, was, now) => this.drive(id, was, now)
    renewals.heard = (thread) => this.renewed(thread)
    renewals.gone = (id) => this.end(id, 'delete', false)
  }
  get thread(): Thread | null {
    return this.open
  }
  get root(): string | null {
    return (this.head ? spaceOfThread(this.head)?.root : workspace.activeSpace?.root) ?? null
  }
  threadOf(id: string): Thread | null {
    return this.live.get(id) ?? null
  }
  get provider(): Provider | null {
    return providerOf(this.head)
  }
  get model(): ModelInfo | null {
    return this.head && this.known.of(this.head)
  }
  know(spaces: readonly string[]): void {
    const known = this.list.spaces
    if (this.started && spaces.length === known.length && spaces.every((one, at) => one === known[at])) return
    this.list.spaces = [...spaces]
    if (this.started) {
      void this.arrive()
      return
    }
    this.started = true
    otherWindowWrote((id) => this.heardWritten(id))
    windows.closed(this.headsSoon)
    hearDeleted()
    $effect.root(() => {
      $effect(() => {
        const asks = agentMarks.asks
        untrack(() => this.asked(asks))
      })
    })
    otherWindowStopped((id) => this.end(id, 'stop', false))
    onMoves((moves) => this.moved(moves))
    this.listing = false
    this.popover = null
    if (!this.open) this.show(this.fresh())
    void this.arrive()
  }
  here(space: string): void {
    this.space = space
    if (!this.open || !space || !this.isBlank(this.open)) return
    this.open.space = space
    this.head = headOf(this.open)
  }
  private isBlank(thread: Thread): boolean {
    return isNew(thread) && !this.running.includes(thread.id)
  }
  private moved(moves: readonly Move[]): void {
    for (const thread of this.live.values())
      for (const one of [thread, thread.own]) if (one?.provider) one.provider = movedTo(one.provider, moves)
    this.known.moved(moves)
    this.list.moved(moves)
    this.redraw()
  }
  private arrived = false
  private async arrive(): Promise<void> {
    const { spaces } = this.list
    for (const space of spaces) await adoptOldAsk(space)
    if (spaces[0]) await adoptFormer(spaces[0])
    if (this.list.spaces !== spaces || !(await this.list.read())) return
    const heads = this.every
    if (this.arrived || !spaces.length) return
    this.arrived = true
    await this.lookForWords()
    const { last, before } = this.cameFrom === undefined ? lastOpen() : { last: this.cameFrom, before: [] }
    const id =
      heads.find((one) => one.id === last)?.id ?? heads.find((one) => before.includes(one.id) && !one.archived)?.id
    const open = this.open
    if (id && (!open || this.isBlank(open))) await this.openThread(id, false)
  }
  private changedHead(thread: Thread): Promise<void> {
    if (!isDeleted(thread.id)) this.live.set(thread.id, isHere(thread))
    if (thread === this.open) this.head = headOf(thread)
    this.list.again()
    return this.kept(thread)
  }
  private async kept(thread: Thread): Promise<void> {
    if (!isNew(thread)) await keepThread(thread).catch(() => undefined)
  }
  private standsBy(id: string): void {
    waitsHere(id, turns.of(id).turn.at === 'waiting' || !!tasks.of(id).length)
  }
  worked(id: string): void {
    this.standsBy(id)
    const thread = this.threadOf(id)
    if (thread && !this.running.includes(id)) void this.changedHead(thread)
  }
  private async change(id: string, by: (thread: Thread) => void): Promise<void> {
    const thread = await this.held(id)
    if (!thread) return
    by(thread)
    await this.changedHead(thread)
  }
  pin(id: string, on = true): Promise<void> {
    return this.change(id, (thread) => putFields(thread, { pinned: on ? Date.now() : null }))
  }
  spaceOf(id: string): string | null {
    return this.list.spaceOf(id)
  }
  private async spaceFound(id: string): Promise<string | null> {
    if (this.spaceOf(id) === null) await this.list.read()
    return this.spaceOf(id)
  }
  private fresh(): Thread {
    const provider = providerForNew()
    const model = provider ? modelFor(provider) : ''
    const effort = provider ? effortFor(provider.id, model) : 'auto'
    return newThread(this.space || (this.list.spaces[0] ?? ''), provider?.id ?? '', model, effort, lastMode())
  }
  follow(provider: Provider | null): void {
    const thread = this.open
    if (!thread || !provider || thread.provider === provider.id || !this.isBlank(thread)) return
    thread.provider = provider.id
    thread.model = modelFor(provider)
    thread.effort = effortFor(provider.id, thread.model)
    thread.usage = noUsage(null)
    this.head = headOf(thread)
    void this.loadModels(provider)
  }
  private show(thread: Thread): void {
    this.choices++
    const before = this.open
    this.open = thread
    this.live.set(thread.id, isHere(thread))
    if (before && before !== thread) this.spare(before)
    this.trouble = null
    this.dropped = []
    this.everything = true
    this.redraw()
    if (thread.turns.length) rememberOpen(thread.id)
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
    if (open && this.isBlank(open) && !this.queued[open.id]?.length) {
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
  sendIn(thread: Thread, text: string, chips: Mention[], around: Around, once?: Once): Promise<Ended> {
    return new Promise((settle) => {
      this.enqueue(thread, { ...saidNow(text), chips, around, ...(once ? { once } : {}), settle })
    })
  }
  watched = $state.raw<Readonly<Record<string, Watched>>>({})
  private readonly watches = new Set<{ thread: Thread }>()
  private readonly isWatched = (thread: Thread) => [...this.watches].some((one) => one.thread === thread)
  private readonly drawWatched = onceAFrame(() => {
    this.watched = Object.fromEntries([...this.watches].map(({ thread }) => [thread.id, drawnOf(thread)]))
  })
  private redrawWatched(thread: Thread): void {
    this.live.set(thread.id, isHere(thread))
    this.watched = { ...this.watched, [thread.id]: drawnOf(thread) }
  }
  watch(thread: Thread): () => void {
    const own = { thread }
    this.watches.add(own)
    this.redrawWatched(thread)
    return () => {
      if (!this.watches.delete(own) || this.isWatched(thread)) return
      this.watched = Object.fromEntries(Object.entries(this.watched).filter(([id]) => id !== thread.id))
      this.spare(thread)
    }
  }
  peek(id: string): () => void {
    let left = false
    let unwatch: (() => void) | null = null
    void this.held(id).then((thread) => {
      if (!thread) return
      if (left) this.spare(thread)
      else unwatch = this.watch(thread)
    })
    return () => {
      left = true
      unwatch?.()
    }
  }
  adopt(thread: Thread, open = false): void {
    this.live.set(thread.id, isHere(thread))
    if (open) {
      this.listing = false
      agentMarks.open = null
      this.show(thread)
    }
    this.list.again()
    void keepThread(thread).catch(() => undefined)
  }
  startAside(space: string, title: string, mode: Mode, text: string, only?: string[]): Promise<Ended> {
    const thread = { ...this.fresh(), space, title, mode, ...(only ? { only } : {}) }
    this.adopt(thread)
    return this.turn(thread, text)
  }
  touched(thread: Thread): void {
    if (thread === this.open) {
      this.everything = true
      this.draw()
    }
    void this.changedHead(thread)
  }
  private asks: readonly Ask[] = []
  asked(now: readonly Ask[]): void {
    const was = this.asks
    this.asks = now
    const held = ({ thread = '' }: Ask) => (turns.isHeld(thread) ? (this.live.get(thread) ?? []) : [])
    const not = (among: readonly Ask[]) => (ask: Ask) => !among.some((one) => one.id === ask.id)
    for (const thread of was.filter(not(now)).flatMap(held)) void this.changedHead(thread)
    for (const thread of now.filter(not(was)).flatMap(held)) {
      thread.answered = Date.now()
      void this.changedHead(thread)
    }
  }
  line(thread: Thread, text: string, code: NoticeCode = 'command', among: Among = {}): void {
    thread.turns.push(toldTurn({ kind: 'notice', code, text, ...among }))
    thread.answered = thread.updated = Date.now()
    this.touched(thread)
  }
  private commanded = $state.raw<readonly { thread: Thread }[]>([])
  commandedIn(thread: Thread): () => void {
    const mine = { thread }
    this.commanded = [...this.commanded, mine]
    return () => {
      this.commanded = this.commanded.filter((one) => one !== mine)
      if (thread === this.open) this.redraw()
      this.spare(thread)
    }
  }
  saw(id: string): Promise<void> {
    return this.change(id, (thread) => putFields(thread, { seen: Date.now() }))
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
    void this.list.read()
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
  private heard(thread: Thread, event: EngineEvent, tell: Running['tell']): void {
    if (event.type === 'turn') {
      this.changed.add(event.turn.id)
      if (event.turn.role === 'you') {
        if (!hasAnswer(thread.own?.turns)) delete thread.own?.turns
        if (event.turn.steered) this.took(thread, event.turn, tell)
        else {
          tell({ type: 'asked' })
          if (thread === this.open) this.redraw()
        }
      } else {
        if (event.turn.parts.some(isSaid)) delete thread.own?.turns
        thread.answering = event.turn.id
        this.writes.now(thread)
        if (thread === this.open) rememberOpen(thread.id)
      }
    } else if (event.type === 'part') {
      if (isSaid(event.part)) delete thread.own?.turns
      this.changed.add(event.turn)
      this.writes.grew(thread, event.part)
    } else if (event.type === 'done') {
      this.everything = true
    }
    if (thread === this.open) this.draw()
    if (this.isWatched(thread)) this.drawWatched()
  }
  private took({ id }: Thread, { draft }: Turn, tell: Running['tell']): void {
    const word = turns.of(id).words.find((one) => one.at === 'steering' && one.text === draft?.text)
    if (!word || !draft) return
    draft.id = word.id
    tell({ type: 'took', id: word.id })
  }
  private readonly writes = new AnswerWrites(
    (thread) => this.kept(thread),
    () => this.running.flatMap((id) => this.live.get(id) ?? []).filter((one) => one.answering),
  )
  private readonly pursued = new Set<string>()
  private readonly reads = new Reads(({ id, goal }) => {
    if (goal?.state !== 'pursuing' || this.pursued.has(id)) return
    this.pursued.add(id)
    void goalFreed(id).then((over) => {
      this.pursued.delete(id)
      if (over) void this.readAgain(id)
    })
  })
  private async readAgain(id: string): Promise<void> {
    const held = oneHere(id)
    if (!held) {
      this.reads.drop(id)
      turns.step(id, { type: 'freed' })
    }
    if (!held || turns.isHeld(id)) return
    const read = await this.reads.read(id, () => storedThread(held.space, id))
    if (!read || isDeleted(id)) return
    if (turns.isHeld(id)) this.reads.wrote(id)
  }
  private renewed(thread: Thread): void {
    if (this.open === thread) this.showAgain(thread)
    if (this.isWatched(thread)) this.redrawWatched(thread)
  }
  heardWritten(id: string): void {
    this.reads.wrote(id)
    void this.readAgain(id)
    this.headsSoon()
  }
  private readonly headsSoon = whenQuiet(() => void this.list.read(), KEEP_QUIET, KEEP_AT_MOST)
  private async awaitFreed(id: string, turn: At): Promise<void> {
    const look = async () => {
      if (await answerFreed(id)) await this.readAgain(id)
      return turns.of(id).turn !== turn || null
    }
    await found(look, { waits: { first: ANSWER_BEAT, most: 4 * ANSWER_BEAT } })
  }
  submit(around: Around): void {
    const text = this.text.trim()
    const chips = this.chips
    if (!text && !chips.length) return
    this.chips = []
    this.taken()
    this.say(this.ensure(), text, chips, around)
  }
  readonly saidEdit = new Edits()
  editing = $derived(this.saidEdit.of(this.head?.id))
  startEdit(turn?: string): void {
    const thread = this.open
    if (!thread || this.answers(thread)) return
    const message = turn ? thread.turns.find((one) => one.id === turn) : checkpoints(thread.turns).at(-1)
    if (message?.draft) this.saidEdit.begin(thread.id, message.id, message.draft.text)
  }
  resend(text: string): void {
    const thread = this.open
    const turn = this.editing?.id
    const words = text.trim()
    if (!thread || !turn || !words || this.answers(thread)) return
    this.saidEdit.end(thread.id)
    const { id, chips, around } = saidNow(words)
    this.resent = { id, chat: thread.id, text: words, chips, around }
    void editMessage(thread, turn, words, this).finally(() => (this.resent = null))
  }
  private resent = $state.raw<Waiting | null>(null)
  fill(thread: Thread, text: string): void {
    this.saidEdit.end(thread.id)
    turns.step(thread.id, { type: 'leave' })
    const word = saidNow(text)
    if (!text.trim()) return
    if (thread === this.open) this.backInField(word)
    else if (!isDeleted(thread.id)) turns.step(thread.id, { type: 'put', word })
  }
  unfill(thread: Thread, text: string): void {
    if (thread === this.open && `${this.text}\n\n`.startsWith(`${text}\n\n`))
      this.text = this.text.slice(text.length + 2)
  }
  taken(): void {
    this.text = ''
  }
  working(id: string): boolean {
    const commanded = this.commanded.some(({ thread }) => thread.id === id)
    return (commanded || this.answers({ id }) || tasks.answering(id)) && this.states.get(id) !== 'needs-input'
  }
  answers({ id }: Pick<Thread, 'id'>): boolean {
    return this.running.includes(id) || turns.isAway(id)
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
    this.enqueue(thread, { ...saidNow(text), chips, around, ...(once ? { once } : {}) })
    writing(this.keepWaiting())
  }
  private enqueue(thread: Thread, word: Word): void {
    this.live.set(thread.id, isHere(thread))
    turns.step(thread.id, { type: 'say', word })
    if (turns.isAway(thread.id)) void this.readAgain(thread.id)
  }
  turn(thread: Thread, text: string, once?: Once, attached: readonly Attached[] = []): Promise<Ended> {
    const chips = attached.map((one) => ({ ...one, kind: 'words' as const, id: one.label }))
    return this.sendIn(thread, text, chips, { front: null, selection: '' }, once)
  }
  private readonly stoppers = new Map<string, AbortController>()
  private drive(id: string, was: Register, now: Register): void {
    const { turn, words } = now
    for (const one of dropped(was, now)) one.settle?.(endedBy('stopped'))
    if (turn === was.turn) return
    this.standsBy(id)
    const thread = this.live.get(id)
    if (thread && turn.at === 'lost') leaveTo(thread)
    if (turn.at === 'stopping' || !('run' in turn) || turn.at === 'lost') this.stoppers.get(id)?.abort()
    if (turn.at === 'elsewhere') void this.awaitFreed(id, turn)
    if (turn.at === 'waiting') atMoment(turn.until + AFTER_RESET, () => void this.due(id, turn))
    const word = turn.at === 'claiming' && words.find((one) => one.at === 'going')
    if (thread && word) void this.run(thread, turn.run, word)
  }
  private async run(thread: Thread, run: number, word: Word): Promise<void> {
    const { id } = thread
    const tell: Running['tell'] = (event) => turns.step(id, { ...event, run })
    const stop = () => turns.step(id, { type: 'stop', run })
    const now = () => {
      const { turn } = turns.of(id)
      return 'run' in turn && turn.run === run ? turn.at : 'lost'
    }
    const follows = isNew(thread) && thread.provider === providerForNew()?.id
    this.saidEdit.end(id)
    if (thread === this.open) this.trouble = null
    word.once?.signal?.addEventListener('abort', stop, { once: true })
    if (word.once?.signal?.aborted) stop()
    const taken = await take(thread, () => tell({ type: 'lost' })).catch(() => null)
    const { goes } = word.once ?? {}
    if (taken && goes && now() === 'claiming' && !(goes() && (await taken.put().catch(() => false))))
      turns.step(id, { type: 'drop', id: word.id })
    if (taken) tell({ type: 'claimed' })
    if (!taken || now() !== 'answering') {
      taken?.release()
      tell({ type: 'refused' })
      tell({ type: 'settled' })
      return
    }
    delete thread.archived
    hold(thread)
    unawaited(this.changedHead(thread))
    const stopper = new AbortController()
    this.stoppers.set(id, stopper)
    const { signal } = stopper
    const work = word.work ?? ((on: Running) => this.ask(thread, word, on))
    const ended = await work({ signal, tell }).catch(fell(signal))
    this.stoppers.delete(id)
    if (signal.aborted && ended.stop !== 'error') ended.stop = 'stopped'
    if (readOutside(thread.turns)) ended.outside = true
    this.handBack(thread)
    delete thread.answering
    this.writes.over(thread)
    if (now() === 'lost') leaveTo(thread)
    else await this.ended(thread, ended, tell, follows)
    taken.release()
    tell({ type: 'settled' })
    word.settle?.(ended)
    this.everything = true
    if (thread === this.open) this.redraw()
    if (this.isWatched(thread)) this.drawWatched()
    this.list.again()
    this.spare(thread)
  }
  private async ended(thread: Thread, ended: Ended, tell: Running['tell'], follows: boolean): Promise<void> {
    const { stop, turn, limit } = ended
    this.unsent(thread, ended)
    if (turn && stop !== 'stopped') thread.answered = Date.now()
    thread.state = stateAfter(stop)
    const until = stop === 'error' && limit?.state === 'reached' ? limit.until : null
    tell({ type: 'end', until, ids: askedIn(thread) })
    this.everything = true
    const kept = this.changedHead(thread)
    if (thread === this.open) {
      this.redraw()
      if (!isNew(thread)) rememberOpen(thread.id)
      else {
        this.here(this.space)
        if (follows) this.follow(providerForNew())
      }
    }
    if (this.isWatched(thread)) this.drawWatched()
    await kept
  }
  private async ask(thread: Thread, { id, text, chips, around, once }: Word, on: Running): Promise<Ended> {
    const provider = ai.provider(thread.provider)
    const model = once?.model && provider ? await until(on.signal, this.known.meant(provider, once.model)) : undefined
    lend(thread, present({ mode: once?.mode, model, effort: once?.effort }))
    const { front, selection, picked = null } = around
    const gathered = draftOf(text, chips, thread.mode, front, selection, spaceOfThread(thread), picked)
    const draft = { id, ...(await until(on.signal, gathered)), ...(once?.command ? { command: true } : {}) }
    return this.sendDraft(thread, draft, on)
  }
  private unsent(thread: Thread, { stop, turn, error }: Ended): void {
    if (stop === 'stopped' || turn || !error || thread !== this.open) return
    this.trouble = error
    const word = turns.of(thread.id).words.find((one) => one.at === 'going')
    if (!word || word.settle || word.work || word.once) return
    turns.step(thread.id, { type: 'drop', id: word.id })
    this.backInField(word)
  }
  backInField({ text, chips }: { text: string; chips: readonly Mention[] }): void {
    const now = this.text.trim()
    if (text.trim() && now !== text.trim()) this.text = now ? `${text}\n\n${this.text}` : text
    this.chips = [...chips, ...this.chips.filter((one) => !chips.includes(one))]
  }
  composed: Promise<void> = Promise.resolve()
  private readonly field = crypto.randomUUID()
  waiting(): Waiting[] {
    const { text, chips } = this
    const sends = turns.every.flatMap(([chat, { words }]) =>
      words
        .filter((one) => !one.settle && !one.work)
        .map(({ id, text, chips, around, once }) => ({ id, chat, text, chips, around, ...(once ? { once } : {}) })),
    )
    const field = { id: this.field, chat: this.head?.id ?? '', text, chips }
    return [...(this.resent ? [this.resent] : []), ...sends, ...(text.trim() || chips.length ? [field] : [])]
  }
  readonly waitingSoon = afterQuiet(() => writing(this.keepWaiting()), KEEP_QUIET, KEEP_AT_MOST)
  private wordsLeft = false
  private cameFrom: string | undefined
  private look: ((starting: boolean) => Promise<void>) | undefined
  private async lookForWords(): Promise<void> {
    try {
      this.look ??= (await loadSlots()).looksForLeft((starting) => this.wordsBack(starting))
      await this.look(true)
    } catch (error) {
      this.wordsLeft = true
      log('warn', `ai: what waited to be sent could not be read: ${String(error)}`)
    }
  }
  private async keepWaiting(): Promise<void> {
    if (this.wordsLeft) await this.lookForWords()
    await keepWaiting(workspace.windowSlot, this.waitingMay())
  }
  leaveWaiting(): void {
    leaveWaiting(workspace.windowSlot, this.waitingMay())
  }
  private waitingMay(): Waiting[] {
    return $state.snapshot(mayBeKept(this.waiting(), (chat) => (chat ? this.spaceOf(chat) : this.space)))
  }
  private async wordsBack(starting: boolean): Promise<number> {
    this.wordsLeft = false
    try {
      const { from, wait } = await wordsBack(this.every, starting, {
        queue: (chat, word) => turns.step(chat, { type: 'put', word }),
        field: (words) => this.backInField(words),
        composed: () => this.composed,
      })
      this.waitingSoon()
      this.cameFrom = from
      return wait
    } catch (error) {
      this.wordsLeft = true
      log('warn', `ai: what waited to be sent could not be read: ${String(error)}`)
      return 0
    }
  }
  private async due(id: string, turn: At): Promise<void> {
    const thread = await this.held(id)
    if (turns.of(id).turn !== turn) return
    turns.step(id, { type: 'unwait' })
    if (!thread) return
    this.retry(undefined, thread)
    unawaited(this.changedHead(thread))
  }
  private handBack(thread: Thread): void {
    const { provider, model } = thread
    takeBack(thread)
    this.modelTaken(thread, { provider, model })
  }
  private spare(thread: Thread): void {
    const { id } = thread
    if (
      this.live.get(id) !== thread ||
      thread === this.open ||
      this.isWatched(thread) ||
      'run' in turns.of(id).turn ||
      this.writes.has(thread) ||
      tasks.of(id).length ||
      this.commanded.some((one) => one.thread === thread) ||
      onceKept(id, () => this.spare(thread)) ||
      turns.of(id).words.length
    )
      return
    this.list.spare(id)
  }
  private async sendDraft(thread: Thread, draft: Draft, { signal, tell }: Running, again?: number): Promise<Ended> {
    if (isDeleted(thread.id) && (await staysDeleted(thread.id))) return endedBy('stopped')
    const engine = await this.engineFor(thread, signal)
    let ended = endedBy('end')
    let askedAt = again
    await engine.send(
      thread,
      draft,
      (event) => {
        if (event.type === 'turn' && event.turn.role === 'you' && askedAt !== undefined) {
          event.turn.at = askedAt
          askedAt = undefined
        }
        ended = endedAfter(ended, event)
        this.heard(thread, event, tell)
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
      }
    }
    return ended
  }
  steer(): void {
    const thread = this.open
    const text = this.text.trim()
    if (!text || !thread || !this.running.includes(thread.id)) return
    this.taken()
    this.steerWith(thread, saidNow(text))
  }
  private steerWith(thread: Thread, { settle, ...word }: Word): void {
    const { id } = thread
    settle?.(endedBy('stopped'))
    turns.step(id, { type: 'steer', word })
    const { turn, words } = turns.of(id)
    if (!('run' in turn) || !words.some((one) => one.id === word.id && one.at === 'steering')) return
    const { run } = turn
    const provider = ai.provider(thread.provider)
    void Promise.resolve(provider && engineOf(provider.kind))
      .then((engine) => engine?.steer(thread, word.text))
      .catch(() => false)
      .then((took) => {
        if (!took) turns.step(id, { type: 'declined', id: word.id, run })
      })
  }
  stop(): void {
    if (this.open) this.stopIn(this.open.id)
  }
  closeSession(thread: Thread, from = thread.provider): void {
    const provider = ai.provider(from)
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
    const kind = this.busy && providerOf(this.open)?.kind
    return !!kind && steers(kind)
  }
  get queue(): readonly Word[] {
    return (this.head && this.queued[this.head.id]) ?? []
  }
  unqueue(id: string): void {
    if (this.open) turns.step(this.open.id, { type: 'drop', id })
  }
  holding = $derived.by(() => {
    const one = this.queue.find(({ edit }) => edit !== undefined)
    return one ? { id: one.id, text: one.edit ?? one.text } : null
  })
  holdQueued(id: string, text?: string): void {
    const one = this.queue.find((each) => each.id === id)
    if (one && this.open) turns.step(this.open.id, { type: 'edit', id, text: text ?? one.edit ?? one.text })
  }
  changeQueued(id: string, text: string): void {
    const words = text.trim()
    if (!words) {
      this.unqueue(id)
      return
    }
    if (this.open) turns.step(this.open.id, { type: 'save', text: words })
  }
  letQueuedGo(): void {
    if (this.open) turns.step(this.open.id, { type: 'save' })
  }
  steerQueued(id: string): void {
    const one = this.queue.find((each) => each.id === id)
    const thread = this.open
    if (!one || !thread) return
    if (!this.running.includes(thread.id)) {
      turns.step(thread.id, { type: 'go', id })
      return
    }
    if (!one.chips.length) this.steerWith(thread, one)
  }
  moveQueued(from: number, to: number): void {
    if (this.open) turns.step(this.open.id, { type: 'move', from, to })
  }
  retry(model?: { provider: string; id: string }, thread = this.open): void {
    if (!thread || this.answers(thread)) return
    if (model) {
      void this.chooseModel(model.provider, model.id, thread).then((switched) => {
        if (switched) this.retry(undefined, thread)
      })
      return
    }
    const asked = checkpoints(thread.turns).at(-1)
    const draft = asked?.draft
    if (!draft) return
    void this.does(
      thread,
      (on) => {
        const last = checkpoints(thread.turns).at(-1)
        if (!last?.draft || last.id !== asked.id) return Promise.resolve(endedBy('end'))
        lend(thread, { turns: thread.turns.slice(0, thread.turns.indexOf(last)) })
        this.everything = true
        this.redraw()
        return this.sendDraft(thread, last.draft, on, last.at)
      },
      draft,
    )
  }
  retryWith(provider: string, thread = this.open): void {
    const listed = ai.provider(provider)
    if (listed) this.retry({ provider, id: modelFor(listed) }, thread)
  }
  private async engineFor(thread: Thread, signal: AbortSignal): Promise<Engine> {
    const provider = ai.provider(thread.provider)
    if (!provider) throw new Error(NO_PROVIDER)
    await this.known.replaceGone(thread, provider, signal)
    return engineOf(provider.kind)
  }
  waitForReset(on: boolean): void {
    const thread = this.open
    if (!thread || !this.resets[thread.id]) return
    turns.step(thread.id, { type: on ? 'wait' : 'unwait' })
    void this.changedHead(thread)
  }
  setMode(mode: Mode, thread = this.open): void {
    rememberMode(mode)
    if (!thread) return
    putFields(thread, { mode })
    void this.changedHead(thread)
  }
  nextMode(): void {
    this.setMode(nextMode(this.open?.mode ?? lastMode()))
  }
  readonly loadModels = (provider: Provider): Promise<ModelInfo[]> => this.known.load(provider)
  async chooseModel(provider: string, model: string, thread = this.open): Promise<boolean> {
    if (!thread) return false
    const to = { provider, model }
    const info = this.known.listed(to)
    const cost = switchCost(thread.usage, thread, { ...to, window: info?.window ?? null }, thread.autocompact)
    if (cost && !(await maySwitch(cost, info?.name ?? model))) return false
    const compacted = cost?.compacts ? await this.compacted(thread) : 'end'
    if (compacted && compacted !== 'end') return false
    if (isDeleted(thread.id)) return false
    const was = { provider: thread.provider, model: thread.model }
    this.known.choose(thread, to)
    this.modelTaken(thread, was)
    unawaited(this.changedHead(thread))
    const listed = ai.provider(provider)
    if (listed) unawaited(this.loadModels(listed))
    return true
  }
  private modelTaken(thread: Thread, was: Pick<Thread, 'provider' | 'model'>): void {
    if (thread.provider !== was.provider) this.closeSession(thread, was.provider)
    this.known.counted(thread, was)
  }
  modelNamed(name: string, thread = this.open): boolean {
    const provider = providerOf(thread && chosenIn(thread))
    const found = provider && this.known.named(provider.id, name)
    if (found) void this.chooseModel(provider.id, found.id, thread)
    return !!found
  }
  setEffort(effort: Effort | 'next', thread = this.open): void {
    if (thread && this.known.setEffort(thread, effort)) void this.changedHead(thread)
  }
  setFast(on?: boolean): void {
    const thread = this.open
    if (!thread || !this.model?.fast) return
    putFields(thread, { fast: (on ?? !chosenIn(thread).fast) || null })
    void this.changedHead(thread)
  }
  compact(focus?: string): void {
    const thread = this.open
    if (!thread) return
    if (!thread.turns.length) this.trouble = NOTHING_TO_COMPACT
    else void this.compacted(thread, focus)
  }
  private does(thread: Thread, work: NonNullable<Word['work']>, shown?: Draft): Promise<Ended | undefined> {
    if (this.answers(thread)) return Promise.resolve(undefined)
    return new Promise((settle) => {
      this.enqueue(thread, { ...saidNow(''), work, settle, ...present({ shown }) })
    })
  }
  async alone(thread: Thread, work: (signal: AbortSignal) => Promise<Stop>): Promise<Stop | undefined> {
    const failed: unknown[] = []
    const ended = await this.does(thread, async ({ signal }) => {
      const stop = await work(signal).catch((error: unknown) => {
        failed.push(error)
        return 'end' as const
      })
      return endedBy(signal.aborted ? 'stopped' : stop)
    })
    if (failed.length && ended?.stop !== 'stopped') throw failed[0]
    return ended?.stop
  }
  private async compacted(thread: Thread, focus?: string): Promise<Stop | undefined> {
    const ended = await this.does(thread, async ({ signal }) => {
      const work = async () => {
        const engine = await until(signal, this.engineFor(thread, signal))
        compactThread(thread, await until(signal, engine.compact(thread, focus, signal)))
        return endedBy('end')
      }
      const ended = await work().catch(fell(signal))
      if (signal.aborted) thread.turns.push(toldTurn({ kind: 'notice', code: 'stopped', text: '' }))
      return ended
    })
    return ended?.stop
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
    const thread = await this.held(id)
    if (!thread) return
    const named = name ?? (await prompt.ask('chat', { title: 'Rename', value: thread.title, confirmLabel: 'Rename' }))
    if (!named?.trim()) return
    thread.title = named.trim()
    unawaited(this.changedHead(thread))
  }
  async branch(name?: string, from?: string, id = this.open?.id): Promise<void> {
    const choice = this.choices
    const thread = await this.held(id)
    const last = from ? thread?.turns.find((one) => one.id === from) : thread?.turns.at(-1)
    if (!thread || !last || (this.answers(thread) && last === thread.turns.at(-1))) return
    const opens = choice === this.choices
    this.adopt(branchThread(thread, last.id, name ?? thread.title), opens)
    if (opens) this.focus()
  }
  voice(on?: boolean): void {
    void pressLoaded(dictating).then(({ dictation }) => dictation.toggle(on))
  }
  private async held(id = ''): Promise<Thread | null> {
    if (id && !this.live.has(id)) {
      const read = await this.reads.read(id, async () => {
        const space = await this.spaceFound(id)
        return space === null ? null : await latestThread(space, id)
      })
      if (!read || isDeleted(id)) return null
      if (!this.live.has(id)) this.live.set(id, read)
    }
    return this.live.get(id) ?? null
  }
  async exportThread(id = this.open?.id): Promise<void> {
    const thread = await this.held(id)
    if (!thread?.turns.length) return
    await this.noteFrom(threadMarkdown(thread, 'Untitled'), thread)
  }
  async noteFrom(text: string, thread = this.open): Promise<void> {
    if (!thread) return
    const root = spaceOfThread(thread)?.root
    const path = root ? await workspace.noteFrom(text, root) : null
    if (path) {
      wroteWithAi(path, providerOf(thread)?.name ?? 'AI')
      await workspace.open(path)
      return
    }
    const why = root ? 'you can only read this space' : 'no such space'
    if (thread !== this.open) await this.openThread(thread.id)
    this.line(thread, `Save as a note: ${why}`)
  }
  async archive(id = this.open?.id, on = true): Promise<void> {
    const thread = await this.held(id)
    if (!thread) return
    if (on) thread.archived = true
    else delete thread.archived
    if (on) this.end(thread.id, 'archive')
    await this.changedHead(thread)
    if (on && thread === this.open) this.newThread()
  }
  async remove(id = this.open?.id): Promise<void> {
    if (!id) return
    const sure = await prompt.confirm('chat', {
      title: 'Delete this chat?',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!sure) return
    const space = await this.spaceFound(id)
    if (space === null) return
    const deleting = deleteThread(space, id).then(
      () => true,
      () => false,
    )
    this.list.again()
    turns.step(id, { type: 'stop' })
    if (!(await deleting)) {
      this.list.again()
      await this.list.read()
      return
    }
    this.end(id, 'delete')
  }
  private end(id: string, how: 'stop' | 'archive' | 'delete', tell = true): void {
    tasks.stop(id)
    turns.step(id, { type: how === 'delete' ? 'gone' : 'stop' })
    if (tell) void invoke('agents_stop', { thread: id, gone: how === 'delete' }).catch(() => undefined)
    void helpersLoaded().then(({ helpers }) => helpers.stopUnder(id))
    if (tell && how !== 'delete') sayStopped(id)
    if (how === 'stop') return
    const thread = this.threadOf(id)
    if (thread) this.closeSession(thread)
    if (how === 'archive') return
    void helpersLoaded().then(({ helpers }) => helpers.forget(id))
    this.saidEdit.end(id)
    side.forget(id)
    this.live.delete(id)
    if (this.open?.id === id) {
      this.open = null
      this.newThread()
    }
    this.list.again()
  }
}
const helpersLoaded = () => import('../helpers/helpers.svelte')
export const chat = new Chat()
void helpersLoaded().then(({ helpers }) => {
  helpers.released = (thread) => chat.closeSession(thread)
})
owes('work', () => {
  for (const done of keepOwed()) writing(done.catch(() => undefined))
})
owes('end', () => chat.leaveWaiting())
tasks.watch((id) => chat.worked(id))
account.forgetWithSession(() => {
  const chats = [...turns.every.map(([id]) => id), ...tasks.list.map((one) => one.thread)]
  for (const id of new Set(chats)) chat.stopIn(id)
})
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
answerThreadSpaces((id) => chat.spaceOf(id))
function spaceOfThread(thread: Pick<Thread, 'space'>): { id: string; root: string } | null {
  const { spaces, activeSpace } = workspace
  return (thread.space ? spaces.find((one) => one.id === thread.space) : activeSpace) ?? null
}
