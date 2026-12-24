import type { Draft, Engine, EngineEvent, ModelInfo, Part, Stop, Thread, Turn } from '../../../ai-providers/src/api'
import type { Asking, Event, Message, Preset, Providers, Request } from '../../../opencode-client/src/api'
import { Feed, keeping, keepsOf } from '../../../opencode-client/src/api'
import { type Asked, askedAt, askedResult, crateAnswers } from '../chat/approvals'
import type { Setup } from '../chat/engine'
import { ending, until } from '../chat/stopping'
import { OWN_TOOLS, SYSTEM } from '../chat/system'
import { errorText, modelTurn, openTurn, penOf, userStep } from '../chat/transcript'
import { spend } from '../chat/usage'
import { agentOf as grantOf } from '../review/changes'
import { openCodeSessions } from './sessions.svelte'

export interface Wiring {
  session(title?: string): Promise<{ id: string }>
  ofChat(id: string, chat: string): Promise<unknown>
  messages(id: string): Promise<Message[]>
  permissions(): Promise<Request[]>
  questions(): Promise<Request[]>
  prompt(id: string, text: string, how: Asking): Promise<void>
  abort(id: string): Promise<unknown>
  busy(id: string): Promise<boolean>
  summarize(id: string, providerID: string, modelID: string): Promise<unknown>
  revert(id: string, message: string): Promise<unknown>
  providers(): Promise<Providers>
  ready(preset: Preset): Promise<void>
  follow(on: (event: Event) => void): Promise<unknown>
  configured?(): string | undefined
}
interface End {
  stop: Stop
  error?: string
}
const LOOK_EVERY = 5_000
const LOOKS_FOR = 60_000
const STOP_AGAIN = 500
const FAILED = 'OpenCode failed'
const ALL_KEEP =
  'Every OpenCode model you can use may keep or train on your data. Allow them in Settings or connect another provider.'
const after = <T>(ms: number, value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), ms))
export function presetOf(mode: Thread['mode']): Preset {
  return mode === 'auto' || mode === 'full' ? mode : 'approve'
}
export function modelOf(model: string): { providerID?: string; modelID?: string } {
  const at = model.indexOf('/')
  return at > 0 ? { providerID: model.slice(0, at), modelID: model.slice(at + 1) } : {}
}
const idleIn = (event: Event): boolean =>
  event.type === 'session.idle' || (event.type === 'session.status' && event.properties.status.type === 'idle')
function halfCompacted(messages: readonly Message[]): { at: number; id: string; error: string } | null {
  const at = messages.map(({ info }) => info.role).lastIndexOf('user')
  const asked = messages[at]
  if (!asked?.parts.some((part) => part.type === 'compaction' && !part.auto)) return null
  const said = messages.slice(at + 1).flatMap(({ info }) => (info.role === 'assistant' ? [info] : []))
  if (said.some((one) => one.finish && !one.error)) return null
  const error = said.at(-1)?.error
  return { at, id: asked.info.id, error: error?.data?.message ?? error?.name ?? FAILED }
}
function withAsked(parts: readonly Part[], asked: Iterable<Asked>): Part[] {
  const out = [...parts]
  for (const one of asked) {
    const at = askedAt(out, one)
    const part = out[at]
    if (part?.kind !== 'tool') continue
    out[at] = { ...part, state: 'asking', result: askedResult(one) }
  }
  return out
}
export function createOpenCodeEngine(
  setup: Setup,
  wiring: Wiring,
  agentOf: (thread: Thread) => string = () => 'build',
): Engine {
  const answers = setup.answers ?? crateAnswers
  const feed = new Feed()
  const loaded = new Set<string>()
  const heard = new Map<string, Set<(event: Event) => void>>()
  let following: Promise<unknown> | null = null
  function follow(): Promise<unknown> {
    following ??= wiring
      .follow((event) => {
        const session = feed.apply(event)
        if (session) for (const one of heard.get(session) ?? []) one(event)
      })
      .catch((error: unknown) => {
        following = null
        throw error
      })
    return following
  }
  async function sessionFor(thread: Thread): Promise<string> {
    const held = openCodeSessions.of(thread.id)
    if (held) return held
    const made = await wiring.session(thread.title || undefined)
    openCodeSessions.set(thread.id, made.id)
    return made.id
  }
  async function load(session: string): Promise<string | null> {
    const [messages, ...asked] = await Promise.all([wiring.messages(session), wiring.permissions(), wiring.questions()])
    const left = halfCompacted(messages)
    if (left) {
      await wiring.abort(session)
      await wiring.revert(session, left.id)
    }
    feed.load(session, left ? messages.slice(0, left.at) : messages, asked.flat())
    loaded.add(session)
    return left?.error ?? null
  }
  async function quietEnd(session: string): Promise<End> {
    await load(session).catch(() => undefined)
    const last = feed.turns(session).at(-1)
    return last?.role === 'model' && last.took !== undefined ? { stop: 'end' } : { stop: 'error', error: FAILED }
  }
  async function fellQuiet(session: string, begun: () => boolean, signal: AbortSignal): Promise<End> {
    const asked = Date.now()
    let last: boolean | null = true
    for (;;) {
      await until(signal, after(LOOK_EVERY, null))
      const going = await until(
        signal,
        Promise.race([wiring.busy(session), after(LOOKS_FOR, null)]).catch(() => null),
      )
      if (going === false && !begun() && Date.now() - asked < LOOKS_FOR) continue
      if (going === null && last === null) return { stop: 'error', error: FAILED }
      if (going === false && last === false) return await until(signal, quietEnd(session))
      last = going
    }
  }
  const changing = new Map<string, Promise<void>>()
  function inTurn<T>(chat: string, change: () => Promise<T>): Promise<T> {
    const work = (changing.get(chat) ?? Promise.resolve()).then(change)
    const done = work.then(
      () => undefined,
      () => undefined,
    )
    changing.set(chat, done)
    void done.then(() => changing.get(chat) === done && changing.delete(chat))
    return work
  }
  const readied = (thread: Thread, preset: Preset): Promise<string> =>
    inTurn(thread.id, async () => {
      await wiring.ready(preset)
      await follow()
      const id = await sessionFor(thread)
      if (!loaded.has(id)) {
        await wiring.ofChat(id, thread.id)
        await load(id)
      }
      return id
    })
  function compacting(session: string, { providerID, modelID }: Required<ReturnType<typeof modelOf>>) {
    let stopped = false
    let over = false
    const stop = async () => {
      stopped = true
      while (!over) {
        await wiring.abort(session).catch(() => undefined)
        await after(STOP_AGAIN, null)
      }
    }
    const run = async () => {
      loaded.delete(session)
      const wrong = await wiring.summarize(session, providerID, modelID).then(() => null, errorText)
      over = true
      const left = await load(session)
      if (left && !stopped) throw new Error(wrong ?? left)
    }
    return { run, stop }
  }
  async function sendingModel(thread: Thread, session: string): Promise<string> {
    const asked = modelOf(thread.model)
    if (feed.turns(session).length || keeping.shown) return thread.model
    if (asked.providerID && asked.providerID !== 'opencode') return thread.model
    const given = await wiring.providers()
    const hidden = (id: string): boolean => {
      const { providerID = '', modelID = '' } = modelOf(id)
      const entry = given.all.find((one) => one.id === providerID)?.models[modelID]
      return keepsOf(providerID, entry ?? { id: modelID }) !== null
    }
    if (asked.modelID && !hidden(thread.model)) return thread.model
    const connected = given.all.filter((one) => given.connected.includes(one.id))
    const own = wiring.configured?.()
    const picked = [
      ...(own ? [own] : []),
      ...connected.flatMap((one) => (given.default[one.id] ? [`${one.id}/${given.default[one.id] ?? ''}`] : [])),
      ...connected.flatMap((one) => Object.keys(one.models).map((model) => `${one.id}/${model}`)),
    ].find((one) => modelOf(one).modelID && !hidden(one))
    if (!picked) throw new Error(ALL_KEEP)
    return picked
  }
  async function run(thread: Thread, message: Draft, on: (event: EngineEvent) => void, signal: AbortSignal) {
    const { mode } = thread
    const preset = presetOf(mode)
    openTurn(thread, message, on)
    const mine = new Map<string, Turn>()
    const marks = new Map<Turn, string[]>()
    const askedByOrden = new Map<string, Asked>()
    let last: Turn | null = null
    const pen = penOf(thread, on)
    const begin = (id: string | null): Turn => {
      last = modelTurn(thread)
      if (id) mine.set(id, last)
      marks.set(last, [])
      return pen.begin(last)
    }
    const finish = (stop: Stop, error?: string): Stop => {
      const turn = last ?? begin(null)
      for (const one of mine.values()) {
        if (one.usage) spend(thread, one.usage, 'answer')
        one.parts.forEach((part, index) => {
          if (part.kind !== 'tool' || (part.state !== 'asking' && part.state !== 'running')) return
          const approval = part.result?.approval
          if (approval && askedByOrden.has(approval)) void answers.answer(approval, false)
          pen.put(one, index, { kind: 'tool', id: part.id, verb: part.verb, args: part.args, state: 'error' })
        })
      }
      if (stop === 'stopped') pen.say(turn, { kind: 'notice', code: 'stopped', text: '' })
      if (stop === 'error') pen.say(turn, { kind: 'notice', code: 'error', text: error ?? '' })
      on(error === undefined ? { type: 'done', stop } : { type: 'done', stop, error })
      return stop
    }
    const cut = (error: unknown): Stop => (signal.aborted ? finish('stopped') : finish('error', errorText(error)))
    let session: string
    try {
      session = await until(signal, readied(thread, preset))
    } catch (error) {
      return cut(error)
    }
    const before = new Set(feed.turns(session).map((one) => one.id))
    const sync = () => {
      for (const said of feed.turns(session)) {
        if (said.role !== 'model' || before.has(said.id)) continue
        const turn = mine.get(said.id) ?? begin(said.id)
        const seen = marks.get(turn) ?? []
        withAsked(said.parts, askedByOrden.values()).forEach((part, index) => {
          const mark = JSON.stringify(part)
          if (seen[index] === mark) return
          seen[index] = mark
          pen.put(turn, index, part)
        })
        if (said.provider && said.model) turn.model = `${said.provider}/${said.model}`
        if (said.usage) {
          const usage = { ...said.usage, window: thread.usage.window }
          turn.usage = usage
          thread.usage = usage
          on({ type: 'usage', usage })
        }
      }
    }
    let busy = false
    let settle: (end: End) => void = () => undefined
    const ended = new Promise<End>((resolve) => (settle = resolve))
    const listener = (event: Event) => {
      sync()
      if (event.type === 'session.status') busy ||= event.properties.status.type !== 'idle'
      if (event.type === 'session.error' && !signal.aborted) {
        const said = event.properties.error
        settle({ stop: 'error', error: said?.data?.message ?? said?.name ?? FAILED })
      } else if (idleIn(event) && (busy || mine.size)) settle({ stop: signal.aborted ? 'stopped' : 'end' })
    }
    const listening = heard.get(session) ?? new Set()
    listening.add(listener)
    heard.set(session, listening)
    const stopped = (): End => ({ stop: 'stopped' })
    const stop = () => void wiring.abort(session).catch(() => settle(stopped()))
    const over = new AbortController()
    const prompted = async (system: string): Promise<End> => {
      thread.model = await until(signal, sendingModel(thread, session))
      const how = { agent: agentOf(thread), system, ...modelOf(thread.model) }
      const asked = wiring.prompt(session, userStep(message).text, how).then(() => {
        if (over.signal.aborted) return
        if (signal.aborted) stop()
        fellQuiet(session, () => busy || !!mine.size, over.signal).then(
          (end) => settle(signal.aborted ? stopped() : end),
          () => undefined,
        )
      })
      return await ending(signal, Promise.race([asked.then(() => ended), ended]), stop, stopped)
    }
    let unhear: (() => void) | null = null
    try {
      unhear = await until(
        signal,
        answers
          .asked({ agent: grantOf('opencode'), thread: thread.id }, (asked) => {
            askedByOrden.set(asked.id, asked)
            sync()
            void answers.answered(asked.id, over.signal).then(() => {
              askedByOrden.delete(asked.id)
              if (!over.signal.aborted) sync()
            })
          })
          .catch(() => null),
        (hearing) => hearing?.(),
      )
      const own = setup.instructions
        ? await until(
            signal,
            setup.instructions(thread).catch(() => ''),
          )
        : ''
      await until(signal, wiring.ready(preset))
      const end = await prompted([SYSTEM[mode], OWN_TOOLS, own].filter(Boolean).join('\n\n'))
      sync()
      return finish(end.stop, end.error)
    } catch (error) {
      return cut(error)
    } finally {
      over.abort()
      unhear?.()
      listening.delete(listener)
      thread.updated = Date.now()
    }
  }
  return {
    async models() {
      const given = await wiring.providers()
      return given.all
        .filter((one) => given.connected.includes(one.id))
        .flatMap((provider) =>
          Object.values(provider.models).map((model): ModelInfo => {
            const keeps = keepsOf(provider.id, model)
            return {
              id: `${provider.id}/${model.id}`,
              name: model.name,
              window: model.limit.context || null,
              efforts: ['auto'],
              images: false,
              fast: false,
              ...(keeps ? { keeps } : {}),
            }
          }),
        )
    },
    async send(thread, message, on, signal) {
      await run(thread, message, on, signal)
    },
    steer() {
      return Promise.resolve(false)
    },
    async compact(thread, _focus, signal) {
      const { providerID, modelID } = modelOf(thread.model)
      if (!openCodeSessions.of(thread.id) || !providerID || !modelID) return
      const session = await until(signal, readied(thread, presetOf(thread.mode)))
      signal.throwIfAborted()
      const { run, stop } = compacting(session, { providerID, modelID })
      signal.addEventListener('abort', () => void stop(), { once: true })
      await until(signal, inTurn(thread.id, run))
    },
  }
}
