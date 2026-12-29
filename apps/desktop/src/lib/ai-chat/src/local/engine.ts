import { unawaited } from '@orden/contracts'
import { helperCalled } from '../chat/asks'
import { reachOf } from '../chat/reach'
import { ending, until } from '../chat/stopping'
import { COMPACTED, compactThread, type Step, summed, toldIn, userStep } from '../chat/transcript'
import { spend } from '../chat/usage'
import { limitOf, windowOf } from '../chat/window'
import { type End, goesOn, type Pen, type Sent, type Setup, standingFor, written } from '../chat/writing'
import { instructionsKept } from '../store/standing.svelte'
import {
  type Compacted,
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
  type Whole,
} from '../../../ai-providers/src/api'
import { messagesOf, picturesOf, sizeOf, summarized } from './summing'

const { listedModels, openSession, plans, PROGRAMS, promptFor, setupCommands, troubleOf, Untrusted } = localCli
type Asked = Pick<Extract<Step, { role: 'user' }>, 'text' | 'images'>
interface Live {
  session: Session
  reach: string
  holds: () => Promise<boolean>
  standing: string
  model: string
  effort: Effort
  fast: boolean
  account: string
  seed: Asked | null
  told: string | null
  hear: ((said: Heard) => void) | null
  early: Heard[]
  total: NonNullable<Read['total']>
}
const NOTHING = { input: 0, cached: 0, output: 0 }
function pay(thread: Thread, live: Live, { spent, total }: Read): void {
  if (spent) spend(thread, spent, 'answer')
  if (!total) return
  const anew = total.input < live.total.input || total.output < live.total.output
  const from = anew ? NOTHING : live.total
  const since = {
    input: total.input - from.input,
    cached: total.cached - from.cached,
    output: total.output - from.output,
  }
  spend(thread, since, 'answer')
  live.total = total
}
function levelOf(kind: LocalKind, effort: Effort): Level | null {
  if (effort === 'auto' || kind === 'gemini-cli') return null
  if (kind === 'claude-code' && (effort === 'off' || effort === 'minimal')) return null
  return effort
}
const reachKey = (thread: Thread, whole: Whole | null): string => JSON.stringify([thread.mode, reachOf(thread), whole])
const holdsStill = (was: Whole, now: Whole | null): boolean =>
  !!now && (was.shared || !now.shared) && now.kept.every((one) => was.kept.includes(one))
export function createLocalEngine(kind: LocalKind, setup: Setup): Engine {
  const sessions = new Map<string, Live>()
  const running = new Map<string, ((text: string) => void) | null>()
  const windows = new Map<string, number>()
  const releasing = new Set<string>()
  let listed: ModelInfo[] = []
  setup.onWhole?.(() => {
    for (const { holds, session } of sessions.values())
      void holds().then((still) => {
        if (!still) void session.close()
      })
  })
  const wholeOf = (thread: Thread) =>
    kind === 'claude-code' && setup.whole ? setup.whole(thread) : Promise.resolve(null)
  async function commandIn(thread: Thread, account: string, typed: string, signal: AbortSignal) {
    const name = /^\/([\w:-]+)(?=\s|$)/.exec(typed)?.[1]
    const whole = name ? await until(signal, wholeOf(thread)) : null
    if (!whole) return null
    const listed = await until(
      signal,
      setupCommands(account, whole).catch(() => []),
    )
    return listed.some((one) => one.name === name) ? typed : null
  }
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
  async function liveFor(
    thread: Thread,
    provider: Provider,
    asked: string,
    signal: AbortSignal,
    seeding: () => Promise<Asked>,
  ): Promise<Live> {
    const login = await until(signal, ai.login(provider.id))
    const whole = await until(signal, wholeOf(thread))
    const reach = reachKey(thread, whole)
    const held = sessions.get(thread.id)
    const mine = held?.session.opening.login === login && held.account === provider.id
    const fits = mine && held.reach === reach && held.standing === instructionsKept.text
    const knows = held?.told === asked
    if (held && !held.session.ended && fits && knows && (await until(signal, held.session.rest(false)))) return held
    if (held) await until(signal, held.session.close())
    const standing = instructionsKept.text
    const seed = await until(signal, seeding())
    const early: Heard[] = []
    const box: { live?: Live } = {}
    const open = (trust: boolean | null) =>
      openSession(
        {
          tool: kind,
          login,
          agent: { id: provider.id, name: provider.name },
          mode: thread.mode,
          model: thread.model || null,
          effort: levelOf(kind, thread.effort),
          thread: thread.id,
          ...reachOf(thread),
          ...(whole ? { whole: { ...whole, trust } } : {}),
        },
        (said) => {
          if (box.live?.hear) box.live.hear(said)
          else (box.live?.early ?? early).push(said)
        },
      )
    const session = await until(
      signal,
      open(null).catch((error: unknown) => {
        if (!whole || !setup.trusts || !(error instanceof Untrusted)) throw error
        return setup.trusts(whole.folder).then(open)
      }),
      (late) => void late.close(),
    )
    const live: Live = {
      session,
      reach,
      holds: () => (whole ? wholeOf(thread).then((now) => holdsStill(whole, now)) : Promise.resolve(true)),
      standing,
      model: thread.model,
      effort: thread.effort,
      fast: !!thread.fast,
      account: provider.id,
      seed,
      told: null,
      hear: null,
      early,
      total: NOTHING,
    }
    box.live = live
    sessions.set(thread.id, live)
    const holds = await until(signal, live.holds())
    return holds ? live : await liveFor(thread, provider, asked, signal, seeding)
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
  function summarize(thread: Thread, turns: Turn[], focus: string | undefined, signal: AbortSignal) {
    return until(
      signal,
      summarized({ provider: providerOf(thread), thread, turns, window: windowFor(thread), focus }, signal),
    )
  }
  async function seeded({ thread, signal }: Sent, before: Turn[], step: Asked, keep: (made: Compacted) => void) {
    const instructions = await until(signal, standingFor(setup, thread))
    if (!instructions && !before.length) return step
    const rules: Message[] = instructions ? [{ role: 'system', content: instructions }] : []
    const known = () => [...rules, ...messagesOf(thread)]
    const images = () => (kind === 'gemini-cli' ? step.images : picturesOf(thread))
    if (before.length && sizeOf(known(), images().length) > limitOf(windowFor(thread)))
      keep(await summarize(thread, before, undefined, signal))
    return { text: promptFor(known()), images: images() }
  }
  async function answer(sent: Sent, pen: Pen): Promise<End> {
    const { thread, message, signal } = sent
    const before = [...thread.turns]
    pen.open()
    pen.begin()
    pen.switched(setup.provider(thread.provider)?.name ?? thread.provider, thread.model)
    const provider = providerOf(thread)
    const step = userStep(message)
    const upTo = before.at(-1)?.id
    const keep = (made: Compacted) => compactThread(thread, made, { upTo, say: pen.say })
    const live = await liveFor(thread, provider, toldIn(before), signal, () => seeded(sent, before, step, keep))
    await retell(live, thread, signal)
    const command = await commandIn(thread, provider.id, message.text.trim(), signal)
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
        if (said.helper) helperCalled(said.helper.id, said.helper.step)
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
        if (said.compacted && upTo) {
          keep(summed(thread.model, said.compacted))
        } else if (said.compacted !== undefined) pen.say(COMPACTED)
        pay(thread, live, said)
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
      pen.steered(text)
      pen.begin()
    }
    running.set(thread.id, steered)
    try {
      const { text, images } = live.seed ?? step
      const asked = live.session.say(
        command
          ? { kind: 'command', text: text.trim() === command ? '' : text, images, command }
          : { kind: 'turn', text, images },
      )
      return await ending(
        signal,
        asked.then(() => {
          live.told = ''
          live.seed = null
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
      live.hear = null
      if (live.told !== null) live.told = toldIn(thread.turns)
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
      return written(sent, on, async (pen) => {
        running.set(thread.id, null)
        try {
          return await answer(sent, pen)
        } finally {
          running.delete(thread.id)
          const live = sessions.get(thread.id)
          if (releasing.has(thread.id)) letGo(thread.id)
          else if (live) unawaited(live.session.rest(true))
        }
      })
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
    compact: (thread, focus, signal) => summarize(thread, thread.turns, focus, signal),
    release(thread) {
      if (running.has(thread.id)) releasing.add(thread.id)
      else letGo(thread.id)
    },
  }
}
