import { unawaited } from '@orden/contracts'
import {
  KINDS,
  onMoves,
  signedIn,
  type Provider,
  type Api,
  type Draft,
  type Engine,
  type ModelInfo,
  type SignedIn,
  type Thread,
  type ToolOutput,
  type Usage,
} from '../../../ai-providers/src/api'
import { isRecord } from '../../../platform/src/api'
import { anthropic } from './anthropic'
import { ASKS, crateAnswers } from './approvals'
import { catalogue, unlisted, windowIn } from './catalogue'
import { compactionOf, compactThread } from './compact'
import { completions } from './completions'
import { gemini } from './gemini'
import { within } from './effort'
import { learn, learnt } from './learned'
import { Refused } from './request'
import { responses } from './responses'
import { type Adjusted, round } from './round'
import { until } from './stopping'
import { crateTools, type Tools } from './tools'
import { baseEffort, type Call, errorText, stepsOf, type Step, userStep } from './transcript'
import { added, estimate, shouldCompact, spend } from './usage'
import type { Ask, ToolDef, Wire } from './wire'
import { fitOutputs, limitOf, roomFor, tokensIn, windowOf } from './window'
import { type End, type Pen, type Sent, type Setup, standingFor, written } from './writing'
import { allows } from './reach'
import { SYSTEM } from './system'
import { agentOf } from '../review/changes'

const WIRES: Record<Api, Wire> = { anthropic, responses, completions, gemini }
export const MOST_ROUNDS = 40
const GO_ON = 'Go on with the request from where the summary leaves off.'
const MOST_ASKS = 3
const NO_TOOLS = { instructions: '', tools: [] as ToolDef[] }
const apiOf = ({ kind }: Provider): Api => KINDS[kind].api ?? 'completions'
function keptOut(name: string): ToolOutput {
  return { text: `${name} is not available in this chat.`, images: [], error: true }
}
export function createApiEngine(setup: Setup & { tools?: Tools }): Engine {
  const tools = setup.tools ?? crateTools
  const answers = setup.answers ?? crateAnswers
  const listed = new Map<string, ModelInfo[]>()
  const steering = new Map<string, string[]>()
  let moves = 0
  onMoves((moved) => {
    moves++
    for (const one of moved) listed.delete(one.from)
  })
  async function providerOf(thread: Thread, signal: AbortSignal): Promise<SignedIn> {
    const provider = setup.provider(thread.provider)
    if (!provider || !KINDS[provider.kind].api) throw new Error('That provider is not set up yet.')
    return await until(signal, signedIn(provider))
  }
  async function modelOf(provider: SignedIn, id: string, signal: AbortSignal): Promise<ModelInfo> {
    const before = moves
    const known = listed.get(provider.id)
    const models =
      known ??
      (await until(
        signal,
        catalogue(provider).then(
          (found) => {
            if (found.length && before === moves) listed.set(provider.id, found)
            return found
          },
          () => [],
        ),
      ))
    return models.find((one) => one.id === id) ?? unlisted(provider, id)
  }
  async function listingFor(thread: Thread, provider: SignedIn, signal: AbortSignal) {
    const listing = await until(
      signal,
      tools.list(provider, thread.mode).catch(() => NO_TOOLS),
    )
    return { ...listing, tools: listing.tools.filter((one) => allows(thread, one.name)) }
  }
  async function systemFor(thread: Thread, instructions: string, signal: AbortSignal): Promise<string> {
    const own = await until(signal, standingFor(setup, thread))
    return [SYSTEM[thread.mode], instructions, own].filter(Boolean).join('\n\n')
  }
  async function prepared(thread: Thread, message: Draft, signal: AbortSignal) {
    const provider = await providerOf(thread, signal)
    const model = await modelOf(provider, thread.model, signal)
    thread.effort = within(thread.effort, model.efforts)
    if (shouldCompact(thread.usage, estimate(message), thread.autocompact)) {
      await until(
        signal,
        compactBy(provider, thread, undefined, signal).catch(() => undefined),
      )
    }
    const context = allows(thread, 'get_context')
      ? await until(
          signal,
          tools.context(provider, thread.id).catch(() => ''),
        )
      : ''
    const known = learnt(provider.id, model.id).tools
    const listing = known === false ? NO_TOOLS : await listingFor(thread, provider, signal)
    return { provider, model, context, listing, system: await systemFor(thread, listing.instructions, signal) }
  }
  async function answer({ thread, message, signal }: Sent, pen: Pen): Promise<End> {
    const ready = await prepared(thread, message, signal)
    const { provider, context, system } = ready
    let { model, listing } = ready
    const api = apiOf(provider)
    const wire = WIRES[api]
    pen.open(context ? { context } : {})
    pen.begin()
    pen.switched(provider.name, model.name)
    const perMessage = api === 'anthropic' && learnt(provider.id, model.id).perMessage !== false
    let steps: Step[] = stepsOf(
      {
        turns: thread.turns.slice(0, -1),
        provider: provider.id,
        ...(thread.compaction ? { compaction: thread.compaction } : {}),
      },
      api,
      model.id,
      perMessage,
    )
    let addedNow: unknown[] = []
    let used: Usage | null = null
    let whole = false
    steering.set(thread.id, [])
    let start = 0
    const adjusted = (change: Adjusted) => {
      if (change.effort) {
        thread.effort = change.effort
        pen.turn.effort = change.effort
      }
      if (change.efforts) {
        const efforts = change.efforts
        model = { ...model, efforts }
        listed.set(
          provider.id,
          (listed.get(provider.id) ?? []).map((one) => (one.id === model.id ? { ...one, efforts } : one)),
        )
      }
      if (change.toolsRefused) {
        listing = { ...listing, tools: [] }
        pen.say({ kind: 'notice', code: 'no_tools', text: '' })
        start = pen.turn.parts.length
      }
    }
    const signed = (replays: boolean) => {
      const { turn } = pen
      turn.model = model.id
      if (used) turn.usage = used
      if (replays && addedNow.length) turn.replay = { api, model: model.id, messages: addedNow }
    }
    const askNow = (): Ask => ({
      provider,
      model,
      effort: thread.effort,
      base: perMessage ? baseEffort(thread, thread.effort) : thread.effort,
      fast: !!thread.fast,
      system,
      tools: listing.tools,
      steps,
      added: addedNow,
      web: !!message.web,
      perMessage,
    })
    const window = () => windowOf(thread.usage.window, model.window)
    const fitted = async () => {
      if (tokensIn(wire.request(askNow()).body) <= limitOf(window(), thread.autocompact)) return
      const before = thread.turns.slice(0, -1)
      const upTo = before.at(-1)
      if (!upTo) return
      const compacted = await until(
        signal,
        compactionOf(
          {
            thread,
            provider,
            api,
            wire,
            model,
            system,
            tools: listing.tools,
            steps: [...steps, ...(addedNow.length ? [{ role: 'native' as const, messages: addedNow }] : [])],
          },
          signal,
        ).catch(() => null),
      )
      if (!compacted) return
      thread.compaction = { ...compacted, upTo: upTo.id }
      steps = [
        ...stepsOf({ ...thread, turns: before, provider: provider.id }, api, model.id, perMessage),
        { role: 'user', text: GO_ON, images: [] },
      ]
      addedNow = []
      pen.say({ kind: 'notice', code: 'compacted', text: '' })
    }
    try {
      for (let rounds = 0; rounds < MOST_ROUNDS; rounds++) {
        await fitted()
        const { turn } = pen
        start = turn.parts.length
        const result = await round(
          wire,
          askNow(),
          (parts, changed, said) => {
            pen.named(said)
            for (const index of changed) {
              const part = parts[index]
              if (part) pen.put(turn, start + index, { ...part })
            }
          },
          adjusted,
          (usage) => {
            used = used ? added(used, usage) : usage
            spend(thread, usage, 'answer')
            pen.used({ ...usage, window: usage.window ?? model.window })
          },
          signal,
        )
        result.parts.forEach((part, index) => (turn.parts[start + index] = { ...part }))
        addedNow = [...addedNow, ...result.answer.messages]
        const { ending, calls, refusal } = result.answer
        if (ending === 'end' && !turn.parts.some((part) => part.kind === 'text' || part.kind === 'tool')) {
          throw new Error('The model did not answer.')
        }
        if (ending === 'pause') continue
        if (ending === 'tool') {
          const ran = await runCalls(thread, provider, calls, start, pen, signal)
          const now = tokensIn(wire.request(askNow()).body)
          const outputs = fitOutputs(ran, roomFor(window(), limitOf(window(), thread.autocompact), now))
          addedNow = [...addedNow, ...wire.results(outputs)]
        } else if (ending !== 'end') return { stop: ending, ...(refusal ? { text: refusal } : {}) }
        const steered = steering.get(thread.id)?.splice(0) ?? []
        if (steered.length) {
          signed(true)
          steps = [...steps, { role: 'native', messages: addedNow }]
          for (const text of steered) {
            const said = pen.steered(text)
            if (said.draft) steps = [...steps, userStep(said.draft)]
          }
          addedNow = []
          used = null
          pen.begin()
        } else if (ending === 'end') {
          whole = true
          return { stop: 'end' }
        }
      }
      whole = true
      return { stop: 'steps', text: String(MOST_ROUNDS) }
    } catch (error) {
      const window = error instanceof Refused && windowIn(errorText(error))
      if (window) learn(provider.id, model.id, { window })
      throw error
    } finally {
      signed(whole)
      steering.delete(thread.id)
    }
  }
  async function runCalls(
    thread: Thread,
    provider: Provider,
    calls: readonly Call[],
    from: number,
    pen: Pen,
    signal: AbortSignal,
  ): Promise<{ call: Call; output: ToolOutput }[]> {
    const { turn } = pen
    const refuse = (id: string | undefined) => {
      if (id) unawaited(answers.answer(id, false))
    }
    const runCall = async (call: Call): Promise<{ call: Call; output: ToolOutput }> => {
      const ask = async (args = call.args): Promise<ToolOutput> => {
        if (!isRecord(args)) return { text: 'These arguments are not a JSON object.', images: [], error: true }
        if (!allows(thread, call.name)) return keptOut(call.name)
        const work = tools.call(provider, thread.mode, call.name, args, thread)
        return await until(signal, work, ({ approval, waits }) => refuse(approval ?? waits))
      }
      let output = await ask()
      for (let asked = 0; output.approval && asked < MOST_ASKS; asked++) {
        const { approval: id, category = '', site, asks: summary } = output
        const about = { ...(site ? { site } : {}), ...(summary ? { summary } : {}) }
        const allowed = await until(signal, pen.ask({ id, verb: call.name, call: call.id, category, ...about }))
        output = allowed ? await ask() : { text: 'The reader said no.', images: [], error: true }
      }
      while (call.name === ASKS && output.waits) {
        const id = output.waits
        await until(signal, answers.answered(id, signal))
        output = await ask({ id })
      }
      refuse(output.approval)
      const at = turn.parts.findIndex((one, index) => index >= from && one.kind === 'tool' && one.id === call.id)
      const part = turn.parts[at]
      const state = output.approval || output.error ? 'error' : 'ok'
      if (part?.kind === 'tool') pen.put(turn, at, { ...part, args: call.args, state, result: output, at: Date.now() })
      return { call, output }
    }
    await until(
      signal,
      pen.hear(agentOf(provider.id), (asked) => !!asked.questions),
    )
    return await until(signal, Promise.all(calls.map(runCall)))
  }
  async function compactBy(provider: SignedIn, thread: Thread, focus: string | undefined, signal: AbortSignal) {
    const api = apiOf(provider)
    const model = await modelOf(provider, thread.model, signal)
    const listing = await listingFor(thread, provider, signal)
    const system = await systemFor(thread, listing.instructions, signal)
    await compactThread({ thread, provider, api, wire: WIRES[api], model, system, tools: listing.tools, focus }, signal)
  }
  return {
    async models(provider) {
      const models = await catalogue(await signedIn(provider))
      listed.set(provider.id, models)
      return models
    },
    send: (thread, message, on, signal) => {
      const sent = { thread, message, signal }
      return written(setup, sent, on, (pen) => answer(sent, pen))
    },
    steer(thread, text) {
      const list = steering.get(thread.id)
      list?.push(text)
      return Promise.resolve(!!list)
    },
    async compact(thread, focus, signal) {
      await compactBy(await providerOf(thread, signal), thread, focus, signal)
    },
  }
}
