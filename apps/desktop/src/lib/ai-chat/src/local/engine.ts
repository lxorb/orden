import { unawaited } from '@orden/contracts'
import { ending, until } from '../chat/stopping'
import { readOutside, sinceCompaction, summaryOf, textOf, userStep } from '../chat/transcript'
import { estimateText, spend } from '../chat/usage'
import { windowOf } from '../chat/window'
import { type End, goesOn, type Pen, type Sent, type Setup, standingFor, written } from '../chat/writing'
import { instructionsKept } from '../store/standing.svelte'
import {
  type Effort,
  type Engine,
  type ModelInfo,
  type Part,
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
import { agentOf } from '../review/changes'

const { listedModels, openSession, plans, PROGRAMS, promptFor, troubleOf } = localCli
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
export function createLocalEngine(kind: LocalKind, setup: Setup): Engine {
  const sessions = new Map<string, Live>()
  const running = new Map<string, (text: string) => void>()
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
  async function answer({ thread, message, signal }: Sent, pen: Pen): Promise<End> {
    const before: Thread = { ...thread, turns: [...thread.turns] }
    pen.open()
    pen.begin()
    pen.switched(setup.provider(thread.provider)?.name ?? thread.provider, thread.model)
    const provider = providerOf(thread)
    const live = await liveFor(thread, provider, lastAsked(before.turns), signal)
    await retell(live, thread, signal)
    const read: (line: string) => Read = PROGRAMS[kind].reader()
    const heard: Read = {}
    let answered = ''
    let thinkingAt = 0
    const finished = new Promise<End>((resolve) => {
      const broke = (end: Parameters<typeof troubleOf>[2]) =>
        resolve(
          signal.aborted || end.stopped
            ? { stop: 'stopped' }
            : { stop: 'error', text: troubleOf(kind, heard, end, !!answered) ?? 'The model did not answer.' },
        )
      const ended = (how: NonNullable<Read['ended']>) => {
        if (how === 'end' && !signal.aborted) resolve({ stop: 'end' })
        else broke({ code: 1, timedOut: false, stopped: how === 'stopped', err: '' })
      }
      const grow = (part: Part) => pen.put(pen.turn, pen.turn.parts.length - 1, part)
      const line = (text: string) => {
        const said = read(text)
        if (said.model) pen.named(said.model)
        if (said.limit) {
          const until = said.limit.until ?? (heard.limit?.state === 'reached' ? heard.limit.until : null)
          heard.limit = { ...said.limit, until }
          plans.heard(live.session.opening.login, heard.limit)
          pen.limited(heard.limit)
        }
        if (said.trouble) heard.trouble = said.trouble
        if (said.signedOut) {
          heard.signedOut = true
          plans.signedOut(live.session.opening.login)
        }
        if (said.thinking) {
          const last = pen.turn.parts.at(-1)
          if (last?.kind === 'thinking') grow({ ...last, text: last.text + said.thinking, ms: Date.now() - thinkingAt })
          else {
            thinkingAt = Date.now()
            pen.say({ kind: 'thinking', text: said.thinking, ms: 0 })
          }
        }
        if (said.text) {
          answered += said.text
          const last = pen.turn.parts.at(-1)
          if (last?.kind === 'text') grow({ ...last, text: last.text + said.text })
          else pen.say({ kind: 'text', text: said.text })
        }
        if (said.tool) {
          const { id, name, args, done } = said.tool
          const row = pen.find((one, turn) => one.id === id && (turn === pen.turn || goesOn(one)))
          const outcome = done && {
            state: done.error ? ('error' as const) : ('ok' as const),
            result: { text: done.text, images: [], error: done.error },
            at: Date.now(),
          }
          if (!row) pen.say({ kind: 'tool', id, verb: name, args: args ?? {}, state: 'running', ...outcome })
          else if (outcome) pen.put(row.turn, row.index, { ...row.part, ...outcome })
        }
        if (said.compacted) pen.say({ kind: 'notice', code: 'compacted', text: '' })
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
        pen.turn.usage = now
        pen.used(now)
      }
      const hear = (said: Heard) => {
        if (said.kind === 'line') line(said.line)
        else if (said.kind === 'reply' && said.error && said.to !== 'model') {
          heard.trouble = said.error
          ended('error')
        } else if (said.kind === 'end') broke(said.end)
      }
      live.hear = hear
      const early = live.early.splice(0)
      if (live.told === null) for (const said of early) hear(said)
    })
    const steered = (text: string) => {
      live.told = pen.steered(text).id
      pen.begin()
    }
    running.set(thread.id, steered)
    try {
      await until(signal, pen.hear(agentOf(provider.id)))
      const fresh = live.told === null
      const instructions = fresh ? await until(signal, standingFor(setup, thread)) : ''
      const step = userStep(message)
      const seeding = fresh && !!(instructions || before.turns.length)
      const seed = seeding ? seeded(before, instructions, step.text, windowFor(before)) : null
      if (seed?.left) pen.say({ kind: 'notice', code: 'compacted', text: '' })
      const words = lastAsked(thread.turns)
      const asked = live.session.say({ kind: 'turn', text: seed ? seed.text : step.text, images: step.images })
      return await ending(
        signal,
        asked.then(() => {
          live.told = words
          return finished
        }),
        () => {
          unawaited(live.session.say({ kind: 'interrupt' }).catch(() => undefined))
          return Promise.resolve()
        },
        (): End => {
          void live.session.close()
          return { stop: 'stopped' }
        },
      )
    } finally {
      running.delete(thread.id)
      live.hear = null
      if (releasing.has(thread.id)) letGo(thread.id)
    }
  }
  return {
    async models(provider) {
      if (provider.kind !== kind) return []
      listed = await listedModels(kind, provider.id)
      return listed.map((one) => ({ ...one, window: one.window ?? windows.get(one.id) ?? null }))
    },
    send(thread, message, on, signal) {
      const sent = { thread, message, signal }
      return written(setup, sent, on, (pen) => answer(sent, pen))
    },
    async steer(thread, text) {
      const steered = running.get(thread.id)
      const live = sessions.get(thread.id)
      if (!steered || !live || live.session.ended || !steers(kind)) return false
      await live.session.say({ kind: 'steer', text })
      if (running.get(thread.id) !== steered) return false
      steered(text)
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
