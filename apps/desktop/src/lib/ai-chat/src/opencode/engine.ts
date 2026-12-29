import { unawaited } from '@orden/contracts'
import { type Engine, localCli, type ModelInfo, type Thread, type Turn } from '../../../ai-providers/src/api'
import type { Asking, Event, Message, Preset, Providers, Request } from '../../../opencode-client/src/api'
import { Feed, keeping, keepsOf, wasAborted } from '../../../opencode-client/src/api'
import { found, onePerKey } from '../../../platform/src/api'
import { NOTHING_TO_COMPACT } from '../chat/notices'
import { atMost, ending, until } from '../chat/stopping'
import { OWN_TOOLS, SYSTEM } from '../chat/system'
import { errorText, summed, textOf, toldIn, userStep } from '../chat/transcript'
import { spend } from '../chat/usage'
import { limitOf, windowOf } from '../chat/window'
import { partsOf } from '../local/summing'
import { type End, type Pen, type Sent, type Setup, standingFor, written } from '../chat/writing'
import { tellAsks } from './asks'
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
  tell(id: string, text: string): Promise<void>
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
const LANDS = { first: 50, most: 1_000 }
const FAILED = 'OpenCode failed'
const { promptFor } = localCli
const after = <T>(ms: number, value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), ms))
export function modelOf(model: string): { providerID?: string; modelID?: string } {
  const at = model.indexOf('/')
  return at > 0 ? { providerID: model.slice(0, at), modelID: model.slice(at + 1) } : {}
}
function entryIn(given: Providers, model: string) {
  const { providerID, modelID = '' } = modelOf(model)
  return given.all.find((one) => one.id === providerID)?.models[modelID]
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
  const readied = (
    thread: Thread,
    turns: Turn[],
    preset: Preset,
    told: (session: string) => Promise<void>,
  ): Promise<string> =>
    inTurn(thread.id, async () => {
      await wiring.ready(preset)
      await follow()
      thread.model = await sendingModel(thread)
      const held = openCodeSessions.of(thread.id)
      const last = toldIn(turns)
      const knows = held && openCodeSessions.told(thread.id) === last
      const { id } = knows ? { id: held } : await client.session(thread.title || undefined)
      if (!loaded.has(id)) await client.ofChat(id, thread.id)
      if (!knows) {
        await told(id)
        openCodeSessions.set(thread.id, id, last)
      }
      if (!loaded.has(id)) await load(id)
      return id
    })
  async function tell(session: string, thread: Thread, turns: Turn[], signal: AbortSignal): Promise<void> {
    if (!turns.length) return
    const given = await until(signal, client.providers())
    const window = windowOf(thread.usage.window, entryIn(given, thread.model)?.limit.context)
    const parts = partsOf({ ...thread, turns }, limitOf(window))
    for (const part of parts) {
      const { length } = await until(signal, client.messages(session))
      await until(signal, client.tell(session, promptFor(part)))
      const landed = () => client.messages(session).then((all) => all.length > length || null)
      if (!(await until(signal, found(landed, { waits: LANDS, within: LOOKS_FOR, signal })))) throw new Error(FAILED)
      if (parts.length > 1) await until(signal, compacting(thread, session, signal)())
    }
  }
  function compacting(thread: Thread, session: string, signal: AbortSignal): () => Promise<Said> {
    signal.throwIfAborted()
    const { providerID, modelID } = modelOf(thread.model)
    if (!providerID || !modelID) throw new Error(NOTHING_TO_COMPACT)
    const over = new AbortController()
    signal.addEventListener('abort', () => void halt(session, () => false, over.signal), { once: true })
    return () => compacted(thread, session, { providerID, modelID }, () => over.abort())
  }
  async function compacted(
    thread: Thread,
    session: string,
    { providerID, modelID }: Required<ReturnType<typeof modelOf>>,
    over: () => void,
  ): Promise<Said> {
    const before = feed.turns(session).at(-1)?.id
    loaded.delete(session)
    const wrong = await client.summarize(session, providerID, modelID).then(() => null, errorText)
    over()
    const left = await load(session)
    const last = feed.turns(session).at(-1)
    if (last?.role !== 'model' || last.id === before) throw new Error(wrong ?? left ?? FAILED)
    if (last.usage) spend(thread, last.usage, 'compaction')
    return last
  }
  async function sendingModel(thread: Thread): Promise<string> {
    const asked = modelOf(thread.model)
    const answered = thread.turns.some((one) => one.usage && one.model === thread.model)
    if (keeping.shown || (asked.modelID && answered)) return thread.model
    if (asked.providerID && asked.providerID !== 'opencode') return thread.model
    const given = await client.providers()
    const hidden = (id: string): boolean => {
      const { providerID = '', modelID = '' } = modelOf(id)
      return keepsOf(providerID, entryIn(given, id) ?? { id: modelID }) !== null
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
    const turns = [...thread.turns]
    pen.open()
    const session = await until(
      signal,
      readied(thread, turns, mode, (session) => tell(session, thread, turns, signal)),
    )
    const before = new Set(feed.turns(session).map((one) => one.id))
    const said = () => feed.turns(session).filter((one) => !before.has(one.id))
    const mine = new Map<string, { turn: Turn; seen: string[] }>()
    const sync = () => {
      tellAsks(thread.id, feed.asks(session))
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
    let landed = false as boolean
    const prompted = async (system: string): Promise<End> => {
      const how = { agent: agentOf(thread), system, ...modelOf(thread.model) }
      signal.throwIfAborted()
      openCodeSessions.set(thread.id, session)
      const asked = client.prompt(session, userStep(message).text, how).then(() => (landed = true))
      const begun = () => busy || !!mine.size
      const stopTaken = () => asked.then(() => halt(session, begun, over.signal))
      const answered = Promise.race([asked.then(() => ended), ended])
      const cut = () => signal.aborted && landed
      unawaited(fellQuiet(session, said, begun, cut, over.signal).then(settle, () => undefined))
      return await ending(signal, answered, stopTaken, () => ({ stop: 'stopped' }))
    }
    try {
      const own = await until(signal, standingFor(setup, thread))
      await until(signal, wiring.ready(mode))
      const end = await prompted([SYSTEM[mode], OWN_TOOLS, own].filter(Boolean).join('\n\n'))
      sync()
      return end
    } finally {
      over.abort()
      listening.delete(listener)
      tellAsks(thread.id, [])
      if (landed && openCodeSessions.of(thread.id) === session)
        openCodeSessions.set(thread.id, session, toldIn(thread.turns))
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
      return written(sent, on, (pen) => answer(sent, pen))
    },
    steer() {
      return Promise.resolve(false)
    },
    async compact(thread, _focus, signal) {
      if (!openCodeSessions.of(thread.id)) throw new Error(NOTHING_TO_COMPACT)
      const session = await until(
        signal,
        readied(thread, thread.turns, thread.mode, (id) => tell(id, thread, thread.turns, signal)),
      )
      const { parts } = await until(signal, inTurn(thread.id, compacting(thread, session, signal)))
      return summed(thread.model, textOf(parts))
    },
  }
}
