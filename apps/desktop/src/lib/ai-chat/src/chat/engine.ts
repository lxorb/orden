import { unawaited } from '@orden/contracts'
import {
  KINDS,
  onMoves,
  signedIn,
  wasStopped,
  type Provider,
  type Api,
  type Draft,
  type Engine,
  type EngineEvent,
  type ModelInfo,
  type Part,
  type SignedIn,
  type Stop,
  type Thread,
  type ToolOutput,
  type Turn,
  type Usage,
} from '../../../ai-providers/src/api'
import { isRecord } from '../../../platform/src/api'
import { anthropic } from './anthropic'
import { type Answers, askedAt, askedResult, ASKS, crateAnswers } from './approvals'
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
import {
  answeredBy,
  baseEffort,
  type Call,
  continuedWith,
  errorText,
  modelTurn,
  openTurn,
  type Pen,
  penOf,
  stepsOf,
  type Step,
  userStep,
  youTurn,
} from './transcript'
import { added, estimate, shouldCompact, spend } from './usage'
import type { Ask, ToolDef, Wire } from './wire'
import { fitOutputs, limitOf, roomFor, tokensIn, windowOf } from './window'
import { allows } from './reach'
import { SYSTEM } from './system'
import { agentOf } from '../review/changes'

const WIRES: Record<Api, Wire> = { anthropic, responses, completions, gemini }
export const MOST_ROUNDS = 40
const GO_ON = 'Go on with the request from where the summary leaves off.'
const MOST_ASKS = 3
let leaving = false
if (typeof addEventListener === 'function') {
  for (const name of ['beforeunload', 'pagehide']) addEventListener(name, () => (leaving = true))
  for (const name of ['pageshow', 'pointerdown', 'keydown'])
    addEventListener(name, () => (leaving = false), { capture: true, passive: true })
}
export interface Setup {
  provider(id: string): Provider | null
  tools?: Tools
  answers?: Answers
  instructions?(thread: Thread): Promise<string>
}
function lastModel(thread: Thread): string {
  const last = answeredBy(thread)
  return last ? `${last.provider}/${last.model}` : ''
}
const NO_TOOLS = { instructions: '', tools: [] as ToolDef[] }
const apiOf = ({ kind }: Provider): Api => KINDS[kind].api ?? 'completions'
function failRunning(turn: Turn): void {
  for (const part of turn.parts) {
    if (part.kind !== 'tool' || (part.state !== 'running' && part.state !== 'asking')) continue
    part.state = 'error'
    delete part.result
  }
}
function keptOut(name: string): ToolOutput {
  return { text: `${name} is not available in this chat.`, images: [], error: true }
}
export function createApiEngine(setup: Setup): Engine {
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
    const own = setup.instructions
      ? await until(
          signal,
          setup.instructions(thread).catch(() => ''),
        )
      : ''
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
  async function send(
    thread: Thread,
    message: Draft,
    on: (event: EngineEvent) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const pen = penOf(thread, on)
    const stopped = (error: unknown) => wasStopped(error) || signal.aborted || leaving
    const sayStopped = (turn: Turn) => {
      pen.say(turn, { kind: 'notice', code: 'stopped', text: '' })
      on({ type: 'done', stop: 'stopped' })
    }
    let ready: Awaited<ReturnType<typeof prepared>>
    try {
      ready = await prepared(thread, message, signal)
    } catch (error) {
      if (stopped(error)) {
        openTurn(thread, message, on)
        sayStopped(pen.begin(modelTurn(thread)))
      } else on({ type: 'done', stop: 'error', error: errorText(error) })
      return
    }
    const { provider, context, system } = ready
    let { model, listing } = ready
    const api = apiOf(provider)
    const wire = WIRES[api]
    const switched = lastModel(thread)
    openTurn(thread, message, on, context ? { context } : {})
    let turn = pen.begin(modelTurn(thread))
    const say = (part: Part) => pen.say(turn, part)
    const moved = continuedWith({ ...thread, turns: thread.turns.slice(0, -2) }, provider.name)
    if (moved) say(moved)
    else if (switched && switched !== `${thread.provider}/${thread.model}`)
      say({ kind: 'notice', code: 'model', text: model.name })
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
    let answered = ''
    let stop: Stop = 'end'
    steering.set(thread.id, [])
    let start = turn.parts.length
    const adjusted = (change: Adjusted) => {
      if (change.effort) {
        thread.effort = change.effort
        turn.effort = change.effort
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
        say({ kind: 'notice', code: 'no_tools', text: '' })
        start = turn.parts.length
      }
    }
    const close = (whole: boolean) => {
      turn.model = model.id
      if (used) turn.usage = used
      if (whole && addedNow.length) turn.replay = { api, model: model.id, messages: addedNow }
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
      say({ kind: 'notice', code: 'compacted', text: '' })
    }
    try {
      for (let rounds = 0; ; rounds++) {
        if (rounds >= MOST_ROUNDS) {
          say({ kind: 'notice', code: 'steps', text: String(MOST_ROUNDS) })
          stop = 'steps'
          break
        }
        await fitted()
        start = turn.parts.length
        const result = await round(
          wire,
          askNow(),
          (parts, changed, said) => {
            if (said && !answered) {
              answered = said
              on({ type: 'model', model: said })
            }
            for (const index of changed) {
              const part = parts[index]
              if (part) pen.put(turn, start + index, { ...part })
            }
          },
          adjusted,
          (usage) => {
            used = used ? added(used, usage) : usage
            thread.usage = { ...usage, window: usage.window ?? model.window }
            spend(thread, usage, 'answer')
            on({ type: 'usage', usage: thread.usage })
          },
          signal,
        )
        result.parts.forEach((part, index) => (turn.parts[start + index] = { ...part }))
        addedNow = [...addedNow, ...result.answer.messages]
        const { ending, calls } = result.answer
        if (ending === 'end' && !turn.parts.some((part) => part.kind === 'text' || part.kind === 'tool')) {
          throw new Error('The model did not answer.')
        }
        if (ending === 'pause') continue
        if (ending === 'tool') {
          const ran = await runCalls(thread, provider, calls, turn, start, pen, signal)
          const now = tokensIn(wire.request(askNow()).body)
          const outputs = fitOutputs(ran, roomFor(window(), limitOf(window(), thread.autocompact), now))
          addedNow = [...addedNow, ...wire.results(outputs)]
        } else if (ending !== 'end') {
          stop = ending
          failRunning(turn)
          say({ kind: 'notice', code: ending, text: result.answer.refusal ?? '' })
          break
        }
        const steered = steering.get(thread.id)?.splice(0) ?? []
        if (steered.length) {
          close(true)
          steps = [...steps, { role: 'native', messages: addedNow }]
          for (const text of steered) {
            const said = pen.begin(youTurn(thread, { text, attachments: [] }, { steered: true }))
            if (said.draft) steps = [...steps, userStep(said.draft)]
          }
          addedNow = []
          used = null
          turn = pen.begin(modelTurn(thread))
          continue
        }
        if (ending === 'end') break
      }
      close(stop === 'end' || stop === 'steps')
      on({ type: 'done', stop })
    } catch (error) {
      close(false)
      failRunning(turn)
      if (stopped(error)) sayStopped(turn)
      else {
        const words = errorText(error)
        if (error instanceof Refused) {
          const window = windowIn(words)
          if (window) learn(provider.id, model.id, { window })
        }
        say({ kind: 'notice', code: 'error', text: words })
        on({ type: 'done', stop: 'error', error: words })
      }
    } finally {
      steering.delete(thread.id)
      thread.updated = Date.now()
    }
  }
  async function runCalls(
    thread: Thread,
    provider: Provider,
    calls: readonly Call[],
    turn: Turn,
    from: number,
    pen: Pen,
    signal: AbortSignal,
  ): Promise<{ call: Call; output: ToolOutput }[]> {
    const replaced = (call: Call, now: Pick<Extract<Part, { kind: 'tool' }>, 'state' | 'result' | 'at'>) => {
      const index = turn.parts.findIndex((one, at) => at >= from && one.kind === 'tool' && one.id === call.id)
      const part = turn.parts[index]
      if (part?.kind !== 'tool') return
      const { kind, id, verb } = part
      pen.put(turn, index, { kind, id, verb, args: call.args, ...now })
    }
    const written = (call: Call, output: ToolOutput) =>
      replaced(call, {
        state: output.approval ? 'asking' : output.error ? 'error' : 'ok',
        result: output,
        at: Date.now(),
      })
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
      const allowed = async (approval: string): Promise<boolean> => {
        try {
          return await until(signal, answers.answered(approval, signal))
        } catch (error) {
          refuse(approval)
          throw error
        }
      }
      let output = await ask()
      for (let asked = 0; output.approval && asked < MOST_ASKS; asked++) {
        written(call, output)
        if (!(await allowed(output.approval))) {
          output = { text: 'The reader said no.', images: [], error: true }
          break
        }
        replaced(call, { state: 'running' })
        output = await ask()
      }
      while (call.name === ASKS && output.waits) {
        const id = output.waits
        await until(signal, answers.answered(id, signal))
        output = await ask({ id })
      }
      written(call, output)
      return { call, output }
    }
    const over = new AbortController()
    const unhear = await until(
      signal,
      answers
        .asked({ agent: agentOf(provider.id), thread: thread.id }, (asked) => {
          if (!asked.questions) return
          const part = turn.parts[askedAt(turn.parts, asked)]
          const call = part?.kind === 'tool' ? calls.find((one) => one.id === part.id) : undefined
          if (!call) return
          replaced(call, { state: 'asking', result: askedResult(asked) })
          void answers.answered(asked.id, over.signal).then(() => {
            if (over.signal.aborted) return answers.answer(asked.id, false)
            const shown = turn.parts.some((one) => one.kind === 'tool' && one.result?.approval === asked.id)
            if (shown) replaced(call, { state: 'running' })
          })
        })
        .catch(() => null),
      (hearing) => hearing?.(),
    )
    try {
      return await until(signal, Promise.all(calls.map(runCall)))
    } finally {
      over.abort()
      unhear?.()
    }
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
    send,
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
