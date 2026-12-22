import {
  continuedWith,
  errorText,
  modelTurn,
  readOutside,
  sinceCompaction,
  summaryOf,
  userStep,
  youTurn,
} from '../chat/transcript'
import { estimateText } from '../chat/usage'
import { windowOf } from '../chat/window'
import { instructionsKept } from '../store/standing.svelte'
import {
  type Draft,
  type Effort,
  type Engine,
  type EngineEvent,
  type GoalState,
  type ModelInfo,
  type Part,
  type Stop,
  type Thread,
  type Turn,
  type Usage,
  ai,
  KIND_NAMES,
  type Heard,
  type Level,
  type LocalKind,
  type LocalRead as Read,
  localCli,
  type Message,
  type Provider,
  type Say,
  type Session,
  steers,
} from '../../../ai-providers/src/api'
import { type Answers, type Asked, askedAt, askedResult, crateAnswers } from '../chat/approvals'
import { agentOf } from '../review/changes'

const {
  GOAL_CLEARED,
  goalHeld,
  goalMessage,
  goalSaid,
  goesOn,
  listedModels,
  modelsIn,
  openSession,
  PLANS,
  plans,
  promptFor,
  QUIET,
  readerOf,
  startsItsOwnTurn,
  troubleOf,
} = await localCli()
export interface LocalSetup {
  provider(id: string): Provider | null
  answers?: Answers
  instructions?(thread: Thread): Promise<string>
}
const STOPPING = 10_000
interface Live {
  session: Session
  reach: string
  standing: string
  model: string
  effort: Effort
  fast: boolean
  account: string
  hear: ((said: Heard) => void) | null
  early: Heard[]
}
interface Running {
  thread: Thread
  on: (event: EngineEvent) => void
  steered: (text: string) => void
}
interface Pursuit {
  said: Say
  state: GoalState | null
  after: Say | null
}
function levelOf(kind: LocalKind, effort: Effort): Level | null {
  if (effort === 'auto' || kind === 'gemini-cli') return null
  if (kind === 'claude-code' && (effort === 'off' || effort === 'minimal')) return null
  return effort
}
function wordsOf(turn: Turn): string {
  return turn.parts
    .map((part) => (part.kind === 'text' ? part.text : ''))
    .join('')
    .trim()
}
const PER_MESSAGE = 8
const sizeOf = (one: Message) => estimateText(one.content) + PER_MESSAGE
function seeded(thread: Thread, instructions: string, message: string, window: number): { text: string; left: number } {
  const summary = thread.compaction ? summaryOf(thread.compaction, readOutside(thread.turns)) : null
  const turns = summary ? sinceCompaction(thread.turns, thread.compaction) : thread.turns
  const said: Message[] = []
  for (const turn of turns) {
    if (turn.role === 'you' && turn.draft) said.push({ role: 'user', content: userStep(turn.draft).text })
    else if (turn.role === 'model') {
      const words = wordsOf(turn)
      if (words) said.push({ role: 'assistant', content: words })
    }
  }
  const rules: Message[] = instructions ? [{ role: 'system', content: instructions }] : []
  const head: Message[] = summary ? [{ role: 'user', content: summary }] : []
  const asked: Message = { role: 'user', content: message }
  const note = (left: number): Message => ({
    role: 'user',
    content: `(${String(left)} earlier messages are left out to fit the model’s window${summary ? '; the summary above stands for what came before them' : ''}.)`,
  })
  let room =
    Math.floor(window / 2) - [...rules, ...head, asked, note(said.length)].reduce((sum, one) => sum + sizeOf(one), 0)
  let from = said.length
  while (from > 0) {
    const one = said[from - 1]
    const size = one ? sizeOf(one) : 0
    if (size > room) break
    room -= size
    from--
  }
  const kept = said.slice(from)
  return { text: promptFor([...rules, ...head, ...(from ? [note(from)] : []), ...kept, asked]), left: from }
}
function reachOf(thread: Thread): string {
  return JSON.stringify([thread.mode, thread.space, thread.without ?? [], thread.only ?? null])
}
export function createLocalEngine(kind: LocalKind, setup: LocalSetup): Engine {
  const sessions = new Map<string, Live>()
  const running = new Map<string, Running>()
  const answers = setup.answers ?? crateAnswers
  const windows = new Map<string, number>()
  const releasing = new Set<string>()
  let listed: ModelInfo[] = []
  function letGo(id: string): void {
    releasing.delete(id)
    const live = sessions.get(id)
    if (!live) return
    sessions.delete(id)
    void live.session.close()
  }
  const windowFor = (thread: Thread): number =>
    windowOf(thread.usage.window, windows.get(thread.model), listed.find((one) => one.id === thread.model)?.window)
  function providerOf(thread: Thread): Provider {
    const provider = setup.provider(thread.provider)
    if (provider?.kind !== kind) throw new Error('That provider is not set up yet.')
    return provider
  }
  async function liveFor(thread: Thread, provider: Provider): Promise<[Live, boolean]> {
    const login = await ai.login(provider.id)
    const held = sessions.get(thread.id)
    const mine = held?.session.opening.login === login && held.account === provider.id
    const fits = mine && held.reach === reachOf(thread) && held.standing === instructionsKept.text
    if (held && !held.session.ended && fits) return [held, false]
    if (held) await held.session.close()
    let session: Session
    const early: Heard[] = []
    const box: { live?: Live } = {}
    try {
      session = await openSession(
        {
          tool: kind,
          login,
          agent: { id: provider.id, name: provider.name },
          mode: thread.mode,
          model: thread.model || null,
          effort: levelOf(kind, thread.effort),
          thread: thread.id,
          ...(thread.without?.length ? { without: thread.without } : {}),
          ...(thread.only ? { only: thread.only } : {}),
          ...(thread.space ? { space: thread.space } : {}),
        },
        (said) => {
          if (box.live?.hear) box.live.hear(said)
          else (box.live?.early ?? early).push(said)
        },
      )
    } catch (error) {
      const words = errorText(error)
      throw new Error(words === 'missing' ? `${KIND_NAMES[kind]} is not installed.` : words, {
        cause: error,
      })
    }
    const live: Live = {
      session,
      reach: reachOf(thread),
      standing: instructionsKept.text,
      model: thread.model,
      effort: thread.effort,
      fast: !!thread.fast,
      account: provider.id,
      hear: null,
      early,
    }
    box.live = live
    sessions.set(thread.id, live)
    return [live, true]
  }
  async function retell(live: Live, thread: Thread): Promise<void> {
    if (thread.model && thread.model !== live.model) {
      await live.session.say({ kind: 'model', model: thread.model })
      live.model = thread.model
    }
    if (thread.effort !== live.effort) {
      await live.session.say({ kind: 'effort', effort: levelOf(kind, thread.effort) })
      live.effort = thread.effort
    }
    if (kind === 'codex' && !!thread.fast !== live.fast) {
      await live.session.say({ kind: 'fast', on: !!thread.fast })
      live.fast = !!thread.fast
    }
  }
  async function run(
    thread: Thread,
    message: Draft,
    on: (event: EngineEvent) => void,
    signal: AbortSignal,
    pursuit: Pursuit | null = null,
  ): Promise<Stop> {
    const switched = [...thread.turns].reverse().find((one) => one.role === 'model')?.model
    const you = youTurn(thread, message)
    const before: Thread = { ...thread, turns: [...thread.turns] }
    thread.turns.push(you)
    if (!thread.title) thread.title = message.text.trim().split('\n')[0]?.slice(0, 80) ?? ''
    on({ type: 'turn', turn: you })
    const begin = (made: Turn) => {
      thread.turns.push(made)
      on({ type: 'turn', turn: made })
      return made
    }
    let turn = begin(modelTurn(thread))
    const first = thread.turns.length - 1
    const say = (part: Part) => {
      turn.parts.push(part)
      on({ type: 'part', turn: turn.id, index: turn.parts.length - 1, part })
    }
    const put = (home: Turn, index: number, part: Part) => {
      home.parts[index] = part
      on({ type: 'part', turn: home.id, index, part })
    }
    const grow = (index: number, part: Part) => put(turn, index, part)
    const partOf = (is: (part: Extract<Part, { kind: 'tool' }>, home: Turn) => boolean): [Turn, number] => {
      for (const home of thread.turns.slice(first)) {
        const at = home.parts.findIndex((part) => part.kind === 'tool' && is(part, home))
        if (at >= 0) return [home, at]
      }
      return [turn, -1]
    }
    const over = new AbortController()
    const open = new Map<string, Asked>()
    const place = () => {
      for (const asked of open.values()) {
        if (partOf((part) => part.result?.approval === asked.id)[1] >= 0) continue
        const at = askedAt(turn.parts, asked)
        const part = turn.parts[at]
        if (part?.kind === 'tool') grow(at, { ...part, state: 'asking', result: askedResult(asked) })
      }
    }
    const moved = continuedWith(before, setup.provider(thread.provider)?.name ?? thread.provider)
    if (moved) say(moved)
    else if (switched && thread.model && switched !== thread.model)
      say({ kind: 'notice', code: 'model', text: thread.model })
    const failed = (error: unknown): Stop => {
      const words = errorText(error)
      say({ kind: 'notice', code: 'error', text: words })
      on({ type: 'done', stop: 'error', error: words })
      return 'error'
    }
    let live: Live
    let opened: boolean
    let provider: Provider
    try {
      provider = providerOf(thread)
      ;[live, opened] = await liveFor(thread, provider)
      if (!opened) await retell(live, thread)
    } catch (error) {
      return failed(error)
    }
    const read: (line: string) => Read = readerOf(kind)
    const heard: Read = {}
    let answered = ''
    let named = false
    let thinkingAt = 0
    let stopping = false
    let between = false
    let quiet: ReturnType<typeof setTimeout> | undefined
    let closing: ((stop: Stop) => void) | null = null
    const finished = new Promise<{ stop: Stop; error?: string }>((resolve) => {
      const close = (stop: Stop, error?: string) => {
        clearTimeout(quiet)
        for (const part of turn.parts) if (part.kind === 'tool' && part.state === 'running') part.state = 'error'
        resolve(error === undefined ? { stop } : { stop, error })
      }
      closing = close
      const ended = (how: NonNullable<Read['ended']>) => {
        if (stopping || how === 'stopped') {
          close('stopped')
          return
        }
        if (how === 'end' && pursuit?.after) {
          const after = pursuit.after
          pursuit.after = null
          between = true
          live.session.say(after).catch((error: unknown) => {
            heard.trouble = errorText(error)
            ended('error')
          })
          return
        }
        if (how === 'end' && pursuit && goesOn(kind) && pursuit.state === 'pursuing') {
          between = true
          quiet = setTimeout(() => close('end'), QUIET)
          return
        }
        if (how === 'end') {
          close('end')
          return
        }
        const name = KIND_NAMES[kind]
        const words =
          troubleOf(name, PLANS[kind], heard, { code: 1, timedOut: false, stopped: false, err: '' }, !!answered) ??
          'The model did not answer.'
        close('error', words)
      }
      const line = (text: string) => {
        const said = read(text)
        if (said.goal && pursuit) {
          pursuit.state = said.goal
          if (between && said.goal !== 'pursuing') {
            close('end')
            return
          }
        }
        if (between && (said.text || said.thinking || said.tool)) {
          between = false
          clearTimeout(quiet)
          if (turn.usage) spend(thread, turn.usage)
          turn = begin(modelTurn(thread))
        }
        if (said.model && !named) {
          named = true
          on({ type: 'model', model: said.model })
        }
        if (said.limit) {
          const until = said.limit.until ?? (heard.limit?.state === 'reached' ? heard.limit.until : null)
          heard.limit = { ...said.limit, until }
          plans.heard(live.session.opening.login, heard.limit)
          on({ type: 'limit', limit: heard.limit })
        }
        if (said.trouble) heard.trouble = said.trouble
        if (said.signedOut) {
          heard.signedOut = true
          plans.signedOut(live.session.opening.login)
        }
        if (said.thinking) {
          const last = turn.parts.at(-1)
          if (last?.kind === 'thinking') {
            grow(turn.parts.length - 1, {
              ...last,
              text: last.text + said.thinking,
              ms: Date.now() - thinkingAt,
            })
          } else {
            thinkingAt = Date.now()
            say({ kind: 'thinking', text: said.thinking, ms: 0 })
          }
        }
        if (said.text) {
          answered += said.text
          const last = turn.parts.at(-1)
          if (last?.kind === 'text') grow(turn.parts.length - 1, { ...last, text: last.text + said.text })
          else say({ kind: 'text', text: said.text })
        }
        if (said.tool) {
          const { id, name, args, done } = said.tool
          const [home, at] = partOf(
            (one, home) => one.id === id && (home === turn || one.state === 'running' || one.state === 'asking'),
          )
          const part = home.parts[at]
          const outcome = done
            ? {
                state: done.error ? ('error' as const) : ('ok' as const),
                result: { text: done.text, images: [], error: done.error },
                at: Date.now(),
              }
            : null
          if (part?.kind === 'tool' && outcome) {
            const asks = part.result?.asks
            const approval = part.result?.approval ?? ''
            if (!open.get(approval)?.questions) open.delete(approval)
            put(home, at, { ...part, ...outcome, result: { ...outcome.result, ...(asks ? { asks } : {}) } })
          } else if (at < 0) say({ kind: 'tool', id, verb: name, args: args ?? {}, state: 'running', ...outcome })
          place()
        }
        if (said.compacted) say({ kind: 'notice', code: 'compacted', text: '' })
        if (said.usage) counted(said.usage)
        if (said.ended) ended(said.ended)
      }
      const counted = (usage: NonNullable<Read['usage']>) => {
        if (usage.window) windows.set(thread.model, usage.window)
        const window =
          usage.window ?? windows.get(thread.model) ?? listed.find((one) => one.id === thread.model)?.window ?? null
        const now: Usage = {
          input: usage.input ?? 0,
          cached: usage.cached ?? 0,
          output: usage.output ?? 0,
          reasoning: usage.reasoning ?? 0,
          window,
        }
        thread.usage = now
        turn.usage = now
        on({ type: 'usage', usage: now })
      }
      const hear = (said: Heard) => {
        if (said.kind === 'line') line(said.line)
        else if (said.kind === 'reply' && said.error && said.to !== 'model') {
          heard.trouble = said.error
          ended('error')
        } else if (said.kind === 'end') {
          if (stopping || said.end.stopped) {
            close('stopped')
            return
          }
          const words =
            troubleOf(KIND_NAMES[kind], PLANS[kind], heard, said.end, !!answered) ?? 'The model did not answer.'
          close('error', words)
        }
      }
      live.hear = hear
      const early = live.early.splice(0)
      if (opened) for (const said of early) hear(said)
    })
    const steered = (text: string) => {
      begin(youTurn(thread, { text, attachments: [] }, { steered: true }))
      turn = begin(modelTurn(thread))
    }
    running.set(thread.id, { thread, on, steered })
    const agent = agentOf(provider.id)
    const unhear = await answers
      .asked((asked) => {
        if (asked.agent !== agent || (asked.thread && asked.thread !== thread.id)) return
        const calls = askedAt(turn.parts, asked) >= 0
        if (!calls && !asked.thread) return
        open.set(asked.id, asked)
        place()
        void answers.answered(asked.id, over.signal).then(() => {
          if (over.signal.aborted) return
          open.delete(asked.id)
          const [home, at] = partOf((part) => part.result?.approval === asked.id)
          const now = home.parts[at]
          if (now?.kind !== 'tool') return
          const result = { text: '', images: [], error: false, ...(asked.summary ? { asks: asked.summary } : {}) }
          put(home, at, { ...now, state: 'running', result })
        })
      })
      .catch(() => () => undefined)
    const stop = () => {
      stopping = true
      if (pursuit) void live.session.say(goalHeld(kind)).catch(() => undefined)
      if (between) {
        closing?.('stopped')
        return
      }
      void live.session.say({ kind: 'interrupt' }).catch(() => undefined)
      setTimeout(() => {
        if (over.signal.aborted) return
        void live.session.close()
        closing?.('stopped')
      }, STOPPING)
    }
    signal.addEventListener('abort', stop, { once: true })
    try {
      const instructions = opened ? ((await setup.instructions?.(thread).catch(() => '')) ?? '') : ''
      const step = userStep(message)
      const seeding = opened && !!(instructions || before.turns.length)
      const seed = seeding ? seeded(before, instructions, step.text, windowFor(before)) : null
      if (seed?.left) say({ kind: 'notice', code: 'compacted', text: '' })
      const text = seed ? seed.text : step.text
      const turnSaid: Say = { kind: 'turn', text, images: step.images }
      if (!pursuit) await live.session.say(turnSaid)
      else if (!startsItsOwnTurn(kind)) {
        await live.session.say(pursuit.said)
        await live.session.say(turnSaid)
      } else if (seeding) {
        pursuit.after = pursuit.said
        await live.session.say(turnSaid)
      } else await live.session.say(pursuit.said)
      if (signal.aborted) stop()
      const end = await finished
      if (end.stop === 'stopped') say({ kind: 'notice', code: 'stopped', text: '' })
      else if (end.stop === 'error') say({ kind: 'notice', code: 'error', text: end.error ?? '' })
      if (turn.usage) spend(thread, turn.usage)
      on(
        end.error === undefined ? { type: 'done', stop: end.stop } : { type: 'done', stop: end.stop, error: end.error },
      )
      return end.stop
    } catch (error) {
      return failed(error)
    } finally {
      over.abort()
      unhear()
      for (const [id, asked] of open)
        if (asked.questions || partOf((part) => part.result?.approval === id)[1] >= 0) void answers.answer(id, false)
      for (const home of thread.turns.slice(first))
        for (const part of home.parts) if (part.kind === 'tool' && part.state === 'asking') part.state = 'error'
      signal.removeEventListener('abort', stop)
      running.delete(thread.id)
      live.hear = null
      thread.updated = Date.now()
      if (releasing.has(thread.id)) letGo(thread.id)
    }
  }
  return {
    async models(provider) {
      if (provider.kind !== kind) return []
      listed = kind === 'gemini-cli' ? modelsIn(kind, null) : modelsIn(kind, await listedModels(kind, provider.id))
      return listed.map((one) => ({ ...one, window: one.window ?? windows.get(one.id) ?? null }))
    },
    async send(thread, message, on, signal) {
      await run(thread, message, on, signal)
    },
    async goal(thread, to, on, signal) {
      if (to.do === 'pause' || to.do === 'clear') {
        const live = sessions.get(thread.id)
        if (live && !live.session.ended) await live.session.say(to.do === 'pause' ? goalHeld(kind) : GOAL_CLEARED)
        return to.do === 'pause' ? 'paused' : 'cleared'
      }
      const pursuit: Pursuit = { said: goalSaid(kind, to), state: 'pursuing', after: null }
      const stop = await run(thread, { text: goalMessage(kind, to), attachments: [] }, on, signal, pursuit)
      if (stop === 'stopped') return 'paused'
      if (stop !== 'end') return null
      return goesOn(kind) ? pursuit.state : null
    },
    async steer(thread, text) {
      const flight = running.get(thread.id)
      const live = sessions.get(thread.id)
      if (!flight || !live || live.session.ended || !steers(kind)) return false
      await live.session.say({ kind: 'steer', text })
      flight.steered(text)
      return true
    },
    async compact(thread, focus, signal) {
      const live = sessions.get(thread.id)
      if (!live || live.session.ended || running.has(thread.id) || signal.aborted) return
      await new Promise<void>((resolve) => {
        const read: (line: string) => Read = readerOf(kind)
        const timer = setTimeout(() => done(), 120_000)
        const done = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', stop)
          live.hear = null
          resolve()
        }
        const stop = () => {
          done()
          letGo(thread.id)
        }
        signal.addEventListener('abort', stop, { once: true })
        live.hear = (said) => {
          const over =
            said.kind === 'end' ||
            (said.kind === 'reply' && said.to === 'compact') ||
            (said.kind === 'line' && finished(read(said.line)))
          if (over) done()
        }
        live.session.say({ kind: 'compact', focus: focus ?? '' }).catch(done)
      })
    },
    rewound(thread) {
      const live = sessions.get(thread.id)
      if (!live || running.has(thread.id)) return
      sessions.delete(thread.id)
      void live.session.close()
    },
    release(thread) {
      if (running.has(thread.id)) releasing.add(thread.id)
      else letGo(thread.id)
    },
  }
}
function finished(heard: Read): boolean {
  return !!heard.compacted || !!heard.ended
}
function spend(thread: Thread, usage: Usage): void {
  const before = thread.spent ?? { input: 0, output: 0 }
  thread.spent = {
    ...before,
    input: before.input + usage.input,
    output: before.output + usage.output,
  }
}
