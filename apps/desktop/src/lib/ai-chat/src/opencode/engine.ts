import { unawaited } from '@orden/contracts'
import type { Engine, ModelInfo, Thread, Turn } from '../../../ai-providers/src/api'
import type { Asking, Event, Message, Preset, Providers, Request } from '../../../opencode-client/src/api'
import { Feed, keeping, keepsOf, wasAborted } from '../../../opencode-client/src/api'
import { found, onePerKey } from '../../../platform/src/api'
import { NOTHING_TO_COMPACT } from '../chat/notices'
import { atMost, ending, until } from '../chat/stopping'
import { OWN_TOOLS, SYSTEM } from '../chat/system'
import { errorText, summed, textOf, userStep } from '../chat/transcript'
import { spend } from '../chat/usage'
import { type End, type Pen, type Sent, type Setup, standingFor, written } from '../chat/writing'
import { agentOf as grantOf } from '../review/changes'
import { openCodeSessions } from './sessions.svelte'

export interface Client {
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
}
export interface Wiring {
  ready(preset: Preset): Promise<unknown>
  follow(on: (event: Event) => void): Promise<unknown>
  configured?(): string | undefined
}
type Said = ReturnType<Feed['turns']>[number]
const LOOK_EVERY = 5_000
const LOOKS_FOR = 60_000
const STOPS = { first: 500, most: 5_000 }
const FAILED = 'OpenCode failed'
const after = <T>(ms: number, value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), ms))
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
export function createOpenCodeEngine(
  setup: Setup,
  client: Client,
  wiring: Wiring,
  agentOf: (thread: Thread) => string = () => 'build',
): Engine {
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
    const made = await client.session(thread.title || undefined)
    openCodeSessions.set(thread.id, made.id)
    return made.id
  }
  async function load(session: string): Promise<string | null> {
    const [messages, ...asked] = await Promise.all([client.messages(session), client.permissions(), client.questions()])
    const left = halfCompacted(messages)
    if (left) {
      await client.abort(session)
      await client.revert(session, left.id)
    }
    feed.load(session, left ? messages.slice(0, left.at) : messages, asked.flat())
    loaded.add(session)
    return left?.error ?? null
  }
  async function quietEnd(session: string, said: () => readonly Said[]): Promise<End> {
    await load(session).catch(() => undefined)
    const last = said().at(-1)
    return last?.role === 'model' && last.took !== undefined ? { stop: 'end' } : { stop: 'error', text: FAILED }
  }
  function halt(session: string, begun: () => boolean, signal: AbortSignal): Promise<true | null> {
    const taken = async () => {
      const running = begun()
      await until(signal, client.abort(session))
      return running || null
    }
    const asked = () => atMost(LOOKS_FOR, taken(), null).catch(() => null)
    return found(asked, { waits: STOPS, signal })
  }
  async function fellQuiet(
    session: string,
    said: () => readonly Said[],
    begun: () => boolean,
    cut: () => boolean,
    signal: AbortSignal,
  ): Promise<End> {
    const asked = Date.now()
    let last: boolean | null = true
    for (;;) {
      await until(signal, after(LOOK_EVERY, null))
      const going = await until(
        signal,
        atMost(LOOKS_FOR, client.busy(session), null).catch(() => null),
      )
      if (going === false && !begun() && Date.now() - asked < LOOKS_FOR) continue
      if (going === null && last === null) return { stop: 'error', text: FAILED }
      if (going === false && last === false)
        return cut() ? { stop: 'stopped' } : await until(signal, quietEnd(session, said))
      last = going
    }
  }
  const inTurn = onePerKey()
  const readied = (thread: Thread, preset: Preset): Promise<string> =>
    inTurn(thread.id, async () => {
      await wiring.ready(preset)
      await follow()
      const id = await sessionFor(thread)
      if (!loaded.has(id)) {
        await client.ofChat(id, thread.id)
        await load(id)
      }
      return id
    })
  function compacting(session: string, { providerID, modelID }: Required<ReturnType<typeof modelOf>>) {
    const over = new AbortController()
    const stop = () => halt(session, () => false, over.signal)
    const run = async () => {
      const before = feed.turns(session).at(-1)?.id
      loaded.delete(session)
      const wrong = await client.summarize(session, providerID, modelID).then(() => null, errorText)
      over.abort()
      const left = await load(session)
      const last = feed.turns(session).at(-1)
      if (last?.role !== 'model' || last.id === before) throw new Error(wrong ?? left ?? FAILED)
      return last
    }
    return { run, stop }
  }
  async function sendingModel(thread: Thread, session: string): Promise<string> {
    const asked = modelOf(thread.model)
    if (feed.turns(session).length || keeping.shown) return thread.model
    if (asked.providerID && asked.providerID !== 'opencode') return thread.model
    const given = await client.providers()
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
    if (!picked) throw new Error(FAILED)
    return picked
  }
  async function answer({ thread, message, signal }: Sent, pen: Pen): Promise<End> {
    const { mode } = thread
    pen.open()
    const session = await until(signal, readied(thread, mode))
    const before = new Set(feed.turns(session).map((one) => one.id))
    const said = () => feed.turns(session).filter((one) => !before.has(one.id))
    const mine = new Map<string, { turn: Turn; seen: string[] }>()
    const sync = () => {
      for (const { id, role, parts, provider, model, usage } of said()) {
        if (role !== 'model') continue
        const { turn, seen } = mine.get(id) ?? { turn: pen.begin(), seen: [] }
        mine.set(id, { turn, seen })
        parts.forEach((part, index) => {
          const mark = JSON.stringify(part)
          if (seen[index] === mark) return
          seen[index] = mark
          pen.put(turn, index, part)
        })
        if (provider && model) turn.model = `${provider}/${model}`
        if (usage) {
          turn.usage = { ...usage, window: thread.usage.window }
          pen.used(turn.usage)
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
        settle(
          wasAborted(said) ? { stop: 'stopped' } : { stop: 'error', text: said?.data?.message ?? said?.name ?? FAILED },
        )
      } else if (idleIn(event) && (busy || mine.size)) settle({ stop: signal.aborted ? 'stopped' : 'end' })
    }
    const listening = heard.get(session) ?? new Set()
    listening.add(listener)
    heard.set(session, listening)
    const over = new AbortController()
    const prompted = async (system: string): Promise<End> => {
      thread.model = await until(signal, sendingModel(thread, session))
      const how = { agent: agentOf(thread), system, ...modelOf(thread.model) }
      signal.throwIfAborted()
      let landed = false
      const asked = client.prompt(session, userStep(message).text, how).then(() => (landed = true))
      const begun = () => busy || !!mine.size
      const stopTaken = () => asked.then(() => halt(session, begun, over.signal))
      const answered = Promise.race([asked.then(() => ended), ended])
      const cut = () => signal.aborted && landed
      unawaited(fellQuiet(session, said, begun, cut, over.signal).then(settle, () => undefined))
      return await ending(signal, answered, stopTaken, () => ({ stop: 'stopped' }))
    }
    try {
      await until(signal, pen.hear(grantOf('opencode')))
      const own = await until(signal, standingFor(setup, thread))
      await until(signal, wiring.ready(mode))
      const end = await prompted([SYSTEM[mode], OWN_TOOLS, own].filter(Boolean).join('\n\n'))
      sync()
      return end
    } finally {
      over.abort()
      listening.delete(listener)
      for (const { turn } of mine.values()) if (turn.usage) spend(thread, turn.usage, 'answer')
    }
  }
  return {
    async models() {
      const given = await client.providers()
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
    send(thread, message, on, signal) {
      const sent = { thread, message, signal }
      return written(setup, sent, on, (pen) => answer(sent, pen))
    },
    steer() {
      return Promise.resolve(false)
    },
    async compact(thread, _focus, signal) {
      const { model } = thread
      const { providerID, modelID } = modelOf(model)
      if (!openCodeSessions.of(thread.id) || !providerID || !modelID) throw new Error(NOTHING_TO_COMPACT)
      const session = await until(signal, readied(thread, thread.mode))
      signal.throwIfAborted()
      const { run, stop } = compacting(session, { providerID, modelID })
      signal.addEventListener('abort', () => void stop(), { once: true })
      const { parts, usage } = await until(signal, inTurn(thread.id, run))
      if (usage) spend(thread, usage, 'compaction')
      return summed(model, textOf(parts))
    },
  }
}
