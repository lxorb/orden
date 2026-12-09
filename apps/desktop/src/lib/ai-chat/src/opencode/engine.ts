import type { Draft, Engine, EngineEvent, ModelInfo, Part, Stop, Thread, Turn } from '../../../ai-providers/src/api'
import type { Asking, Event, Message, Preset, Providers, Request } from '../../../opencode-client/src/api'
import { Feed, keeping, keepsOf } from '../../../opencode-client/src/api'
import { type Asked, crateAnswers } from '../chat/approvals'
import type { Setup } from '../chat/engine'
import { OWN_TOOLS, SYSTEM } from '../chat/system'
import { errorText, modelTurn, youTurn } from '../chat/transcript'
import { agentOf as grantOf } from '../review/changes'
import { openCodeSessions } from './sessions.svelte'

export interface Wiring {
  session(title?: string): Promise<{ id: string }>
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
const LOOK_EVERY = 5_000
const LOOKS_FOR = 60_000
const STOPPING = 10_000
const STOP_AGAIN = 500
const FAILED = 'OpenCode failed'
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
    const at = out.findIndex((part) => part.kind === 'tool' && part.state === 'running' && part.verb === one.verb)
    const part = out[at]
    if (part?.kind !== 'tool') continue
    const result = {
      text: '',
      images: [],
      error: false,
      approval: one.id,
      category: one.category,
      ...(one.site ? { site: one.site } : {}),
      ...(one.summary ? { asks: one.summary } : {}),
    }
    out[at] = { ...part, state: 'asking', result }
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
  async function quietEnd(session: string): Promise<{ stop: Stop; error?: string }> {
    await load(session).catch(() => undefined)
    const last = feed.turns(session).at(-1)
    return last?.role === 'model' && last.took !== undefined ? { stop: 'end' } : { stop: 'error', error: FAILED }
  }
  const undoing = new Map<string, Promise<void>>()
  async function readied(thread: Thread, preset: Preset): Promise<string> {
    await undoing.get(thread.id)
    await wiring.ready(preset)
    await follow()
    const id = await sessionFor(thread)
    if (!loaded.has(id)) await load(id)
    return id
  }
  async function compacted(
    session: string,
    { providerID, modelID }: Required<ReturnType<typeof modelOf>>,
    signal: AbortSignal,
  ): Promise<void> {
    const over = new AbortController()
    const stop = async () => {
      while (!over.signal.aborted) {
        await wiring.abort(session).catch(() => undefined)
        await after(STOP_AGAIN, null)
      }
    }
    const stopping = () => void stop()
    signal.addEventListener('abort', stopping, { once: true })
    loaded.delete(session)
    const wrong = await wiring.summarize(session, providerID, modelID).then(() => null, errorText)
    signal.removeEventListener('abort', stopping)
    over.abort()
    const left = await load(session)
    if (left && !signal.aborted) throw new Error(wrong ?? left)
  }
  async function startsOnKept(thread: Thread): Promise<void> {
    const asked = modelOf(thread.model)
    if (keeping.shown || (asked.providerID && asked.providerID !== 'opencode')) return
    const given = await wiring.providers().catch(() => null)
    if (!given) return
    const hidden = (id: string): boolean => {
      const { providerID = '', modelID = '' } = modelOf(id)
      const entry = given.all.find((one) => one.id === providerID)?.models[modelID]
      return keepsOf(providerID, entry ?? { id: modelID }) !== null
    }
    if (asked.modelID && !hidden(thread.model)) return
    const connected = given.all.filter((one) => given.connected.includes(one.id))
    const own = wiring.configured?.()
    const picked = [
      ...(own ? [own] : []),
      ...connected.flatMap((one) => (given.default[one.id] ? [`${one.id}/${given.default[one.id] ?? ''}`] : [])),
      ...connected.flatMap((one) => Object.keys(one.models).map((model) => `${one.id}/${model}`)),
    ].find((one) => modelOf(one).modelID && !hidden(one))
    if (picked) thread.model = picked
  }
  async function run(thread: Thread, message: Draft, on: (event: EngineEvent) => void, signal: AbortSignal) {
    const fresh = !thread.turns.length
    const { mode } = thread
    const preset = presetOf(mode)
    const you = youTurn(thread, message)
    thread.turns.push(you)
    if (!thread.title) thread.title = message.text.trim().split('\n')[0]?.slice(0, 80) ?? ''
    on({ type: 'turn', turn: you })
    const mine = new Map<string, Turn>()
    const marks = new Map<Turn, string[]>()
    const askedByOrden = new Map<string, Asked>()
    let last: Turn | null = null
    const begin = (id: string | null): Turn => {
      const made = modelTurn(thread)
      thread.turns.push(made)
      if (id) mine.set(id, made)
      marks.set(made, [])
      last = made
      on({ type: 'turn', turn: made })
      return made
    }
    const push = (turn: Turn, part: Part) => {
      turn.parts.push(part)
      on({ type: 'part', turn: turn.id, index: turn.parts.length - 1, part })
    }
    const finish = (stop: Stop, error?: string): Stop => {
      const turn = last ?? begin(null)
      for (const one of mine.values())
        one.parts.forEach((part, index) => {
          if (part.kind !== 'tool' || (part.state !== 'asking' && part.state !== 'running')) return
          const approval = part.result?.approval
          if (approval && askedByOrden.has(approval)) void answers.answer(approval, false)
          const closed: Part = { kind: 'tool', id: part.id, verb: part.verb, args: part.args, state: 'error' }
          one.parts[index] = closed
          on({ type: 'part', turn: one.id, index, part: closed })
        })
      if (stop === 'stopped') push(turn, { kind: 'notice', code: 'stopped', text: '' })
      if (stop === 'error') push(turn, { kind: 'notice', code: 'error', text: error ?? '' })
      on(error === undefined ? { type: 'done', stop } : { type: 'done', stop, error })
      return stop
    }
    const opened = async (): Promise<string> => {
      const id = await readied(thread, preset)
      if (fresh) await startsOnKept(thread)
      return id
    }
    const halted = new Promise<null>((resolve) => {
      if (signal.aborted) resolve(null)
      signal.addEventListener('abort', () => resolve(null), { once: true })
    })
    let session: string
    try {
      const id = await Promise.race([halted, opened()])
      if (id === null) return finish('stopped')
      session = id
    } catch (error) {
      return finish('error', errorText(error))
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
          turn.parts[index] = part
          on({ type: 'part', turn: turn.id, index, part })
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
    let settle: (end: { stop: Stop; error?: string }) => void = () => undefined
    const ended = new Promise<{ stop: Stop; error?: string }>((resolve) => (settle = resolve))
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
    const halting = () => signal.aborted
    const stopped = () => settle({ stop: 'stopped' })
    const stop = () => {
      wiring.abort(session).catch(stopped)
      setTimeout(stopped, STOPPING)
    }
    const over = new AbortController()
    const look = async () => {
      const asked = Date.now()
      let last: boolean | null = true
      for (;;) {
        await after(LOOK_EVERY, null)
        if (over.signal.aborted) return
        const going = await Promise.race([wiring.busy(session), after(LOOKS_FOR, null)]).catch(() => null)
        if (going === false && !busy && !mine.size && Date.now() - asked < LOOKS_FOR) continue
        if (going !== true && going === last) {
          const end = going === null ? { stop: 'error' as const, error: FAILED } : await quietEnd(session)
          settle(signal.aborted ? { stop: 'stopped' } : end)
          return
        }
        last = going
      }
    }
    const unhear = await answers
      .asked((asked) => {
        if (asked.agent !== grantOf('opencode')) return
        askedByOrden.set(asked.id, asked)
        sync()
        void answers.answered(asked.id, over.signal).then(() => {
          askedByOrden.delete(asked.id)
          if (!over.signal.aborted) sync()
        })
      })
      .catch(() => () => undefined)
    signal.addEventListener('abort', stop, { once: true })
    try {
      const own = (await setup.instructions?.(thread).catch(() => '')) ?? ''
      await Promise.race([halted, wiring.ready(preset)])
      if (halting()) return finish('stopped')
      const system = [SYSTEM[mode], OWN_TOOLS, own].filter(Boolean).join('\n\n')
      const how = { agent: agentOf(thread), system, ...modelOf(thread.model) }
      await Promise.race([wiring.prompt(session, message.text, how), ended])
      if (halting()) stop()
      void look()
      const end = await ended
      sync()
      return finish(end.stop, end.error)
    } catch (error) {
      return finish('error', errorText(error))
    } finally {
      over.abort()
      unhear()
      listening.delete(listener)
      signal.removeEventListener('abort', stop)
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
      const preset = presetOf(thread.mode)
      const session = await readied(thread, preset)
      if (signal.aborted) return
      const work = compacted(session, { providerID, modelID }, signal)
      const undone = work.catch(() => undefined)
      undoing.set(thread.id, undone)
      void undone.then(() => undoing.get(thread.id) === undone && undoing.delete(thread.id))
      await work
    },
  }
}
