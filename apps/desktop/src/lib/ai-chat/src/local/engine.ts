import { unawaited } from '@orden/contracts'
import { ending, until } from '../chat/stopping'
import {
  continuedWith,
  errorText,
  modelTurn,
  openTurn,
  penOf,
  readOutside,
  sinceCompaction,
  summaryOf,
  textOf,
  userStep,
  youTurn,
} from '../chat/transcript'
import { estimateText, spend } from '../chat/usage'
import { windowOf } from '../chat/window'
import { instructionsKept } from '../store/standing.svelte'
import {
  type Draft,
  type Effort,
  type Engine,
  type EngineEvent,
  type ModelInfo,
  type Part,
  type Stop,
  type Thread,
  type Turn,
  type Usage,
  ai,
  type Heard,
  type Level,
  type LocalKind,
  type LocalRead as Read,
  localCli,
  type Message,
  type Provider,
  type Session,
  steers,
} from '../../../ai-providers/src/api'
import { type Answers, type Asked, askedAt, askedResult, crateAnswers } from '../chat/approvals'
import { agentOf } from '../review/changes'

const { listedModels, openSession, plans, PROGRAMS, promptFor, troubleOf } = await localCli()
export interface LocalSetup {
  provider(id: string): Provider | null
  answers?: Answers
  instructions?(thread: Thread): Promise<string>
}
interface End {
  stop: Stop
  error?: string
}
interface Live {
  session: Session
  reach: string
  standing: string
  model: string
  effort: Effort
  fast: boolean
  account: string
  told: string | null
  hear: ((said: Heard) => void) | null
  early: Heard[]
  total: NonNullable<Read['total']>
}
const NOTHING = { input: 0, cached: 0, output: 0 }
const lastAsked = (turns: readonly Turn[]): string | null =>
  [...turns].reverse().find((one) => one.role === 'you')?.id ?? null
function pay(thread: Thread, live: Live, { spent, total }: Read, on: 'answer' | 'compaction'): void {
  if (spent) spend(thread, spent, on)
  if (!total) return
  const anew = total.input < live.total.input || total.output < live.total.output
  const from = anew ? NOTHING : live.total
  const since = {
    input: total.input - from.input,
    cached: total.cached - from.cached,
    output: total.output - from.output,
  }
  spend(thread, since, on)
  live.total = total
}
interface Running {
  thread: Thread
  on: (event: EngineEvent) => void
  steered: (text: string) => void
}
function levelOf(kind: LocalKind, effort: Effort): Level | null {
  if (effort === 'auto' || kind === 'gemini-cli') return null
  if (kind === 'claude-code' && (effort === 'off' || effort === 'minimal')) return null
  return effort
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
      const words = textOf(turn.parts).trim()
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
  async function liveFor(thread: Thread, provider: Provider, asked: string | null, signal: AbortSignal): Promise<Live> {
    const login = await until(signal, ai.login(provider.id))
    const held = sessions.get(thread.id)
    const mine = held?.session.opening.login === login && held.account === provider.id
    const fits = mine && held.reach === reachOf(thread) && held.standing === instructionsKept.text
    const knows = held?.told === null || held?.told === asked
    if (held && !held.session.ended && fits && knows) return held
    if (held) await until(signal, held.session.close())
    const early: Heard[] = []
    const box: { live?: Live } = {}
    const session = await until(
      signal,
      openSession(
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
      ),
      (late) => void late.close(),
    )
    const live: Live = {
      session,
      reach: reachOf(thread),
      standing: instructionsKept.text,
      model: thread.model,
      effort: thread.effort,
      fast: !!thread.fast,
      account: provider.id,
      told: null,
      hear: null,
      early,
      total: NOTHING,
    }
    box.live = live
    sessions.set(thread.id, live)
    return live
  }
  async function retell(live: Live, thread: Thread, signal: AbortSignal): Promise<void> {
    if (thread.model && thread.model !== live.model) {
      await until(signal, live.session.say({ kind: 'model', model: thread.model }))
      live.model = thread.model
    }
    if (thread.effort !== live.effort) {
      await until(signal, live.session.say({ kind: 'effort', effort: levelOf(kind, thread.effort) }))
      live.effort = thread.effort
    }
    if (kind === 'codex' && !!thread.fast !== live.fast) {
      await until(signal, live.session.say({ kind: 'fast', on: !!thread.fast }))
      live.fast = !!thread.fast
    }
  }
  async function run(
    thread: Thread,
    message: Draft,
    on: (event: EngineEvent) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const switched = [...thread.turns].reverse().find((one) => one.role === 'model')?.model
    const before: Thread = { ...thread, turns: [...thread.turns] }
    openTurn(thread, message, on)
    const { begin, put, ...pen } = penOf(thread, on)
    let turn = begin(modelTurn(thread))
    const first = thread.turns.length - 1
    const say = (part: Part) => pen.say(turn, part)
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
    const conclude = ({ stop, error }: End) => {
      for (const home of thread.turns.slice(first))
        for (const part of home.parts)
          if (part.kind === 'tool' && (part.state === 'running' || part.state === 'asking')) part.state = 'error'
      if (stop === 'stopped') say({ kind: 'notice', code: 'stopped', text: '' })
      else if (stop === 'error') say({ kind: 'notice', code: 'error', text: error ?? '' })
      on(error === undefined ? { type: 'done', stop } : { type: 'done', stop, error })
    }
    const failed = (error: unknown) =>
      conclude(signal.aborted ? { stop: 'stopped' } : { stop: 'error', error: errorText(error) })
    let live: Live
    let provider: Provider
    try {
      provider = providerOf(thread)
      live = await liveFor(thread, provider, lastAsked(before.turns), signal)
      await retell(live, thread, signal)
    } catch (error) {
      failed(error)
      return
    }
    const read: (line: string) => Read = PROGRAMS[kind].reader()
    const heard: Read = {}
    let answered = ''
    let named = false
    let thinkingAt = 0
    const finished = new Promise<End>((resolve) => {
      const close = (stop: Stop, error?: string) => resolve(error === undefined ? { stop } : { stop, error })
      const ended = (how: NonNullable<Read['ended']>) => {
        if (signal.aborted || how === 'stopped') {
          close('stopped')
          return
        }
        if (how === 'end') {
          close('end')
          return
        }
        const end = { code: 1, timedOut: false, stopped: false, err: '' }
        close('error', troubleOf(kind, heard, end, !!answered) ?? 'The model did not answer.')
      }
      const line = (text: string) => {
        const said = read(text)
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
        pay(thread, live, said, 'answer')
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
          if (signal.aborted || said.end.stopped) {
            close('stopped')
            return
          }
          close('error', troubleOf(kind, heard, said.end, !!answered) ?? 'The model did not answer.')
        }
      }
      live.hear = hear
      const early = live.early.splice(0)
      if (live.told === null) for (const said of early) hear(said)
    })
    const steered = (text: string) => {
      live.told = begin(youTurn(thread, { text, attachments: [] }, { steered: true })).id
      turn = begin(modelTurn(thread))
    }
    running.set(thread.id, { thread, on, steered })
    let unhear: (() => void) | null = null
    try {
      unhear = await until(
        signal,
        answers
          .asked({ agent: agentOf(provider.id), thread: thread.id }, (asked) => {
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
          .catch(() => null),
        (hearing) => hearing?.(),
      )
      const fresh = live.told === null
      const instructions =
        fresh && setup.instructions
          ? await until(
              signal,
              setup.instructions(thread).catch(() => ''),
            )
          : ''
      const step = userStep(message)
      const seeding = fresh && !!(instructions || before.turns.length)
      const seed = seeding ? seeded(before, instructions, step.text, windowFor(before)) : null
      if (seed?.left) say({ kind: 'notice', code: 'compacted', text: '' })
      const words = lastAsked(thread.turns)
      const asked = live.session.say({ kind: 'turn', text: seed ? seed.text : step.text, images: step.images })
      const end = await ending(
        signal,
        asked.then(() => {
          live.told = words
          return finished
        }),
        () => void live.session.say({ kind: 'interrupt' }).catch(() => undefined),
        (): End => {
          void live.session.close()
          return { stop: 'stopped' }
        },
      )
      conclude(end)
    } catch (error) {
      failed(error)
    } finally {
      over.abort()
      unhear?.()
      for (const [id, asked] of open)
        if (asked.questions || partOf((part) => part.result?.approval === id)[1] >= 0)
          unawaited(answers.answer(id, false))
      running.delete(thread.id)
      live.hear = null
      thread.updated = Date.now()
      if (releasing.has(thread.id)) letGo(thread.id)
    }
  }
  return {
    async models(provider) {
      if (provider.kind !== kind) return []
      listed = await listedModels(kind, provider.id)
      return listed.map((one) => ({ ...one, window: one.window ?? windows.get(one.id) ?? null }))
    },
    send: run,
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
      const read: (line: string) => Read = PROGRAMS[kind].reader()
      let timer: ReturnType<typeof setTimeout> | undefined
      const compacted = new Promise<void>((done) => {
        timer = setTimeout(done, 120_000)
        live.hear = (said) => {
          const told = said.kind === 'line' ? read(said.line) : {}
          pay(thread, live, told, 'compaction')
          if (said.kind === 'end' || (said.kind === 'reply' && said.to === 'compact') || finished(told)) done()
        }
        live.session.say({ kind: 'compact', focus: focus ?? '' }).catch(() => done())
      })
      try {
        await until(signal, compacted)
      } catch {
        letGo(thread.id)
      } finally {
        clearTimeout(timer)
        live.hear = null
      }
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
