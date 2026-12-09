import { type AgentHeard, type AgentReaderPort, providePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { EngineEvent, Provider, Thread, ToolOutput } from '../src/lib/ai-providers/src/api'
import { callerOf } from '../src/lib/automation/src/api'

const unshown: string[] = []
vi.mock('../src/lib/notify/src/api', () => ({
  show: () => undefined,
  unshow: (tag: string) => unshown.push(tag),
}))
vi.mock('../src/lib/ai-providers/src/keys', async (original) => ({
  ...(await original<typeof import('../src/lib/ai-providers/src/keys')>()),
  readKey: () => Promise.resolve('sk-test'),
}))
const { asking } = await import('../src/lib/agents/src/ui/asking.svelte')
const { askReader } = await import('../src/lib/agent-host/src/ask')
const { createApiEngine } = await import('../src/lib/ai-chat/src/chat/engine')
const { crateAnswers, replyTo } = await import('../src/lib/ai-chat/src/chat/approvals')
const { newThread } = await import('../src/lib/ai-chat/src/chat/threads')
const { outputIn } = await import('../src/lib/ai-chat/src/chat/tools')
type Store = typeof asking
const told: ((event: AgentHeard) => void)[] = []
const portOver = (store: Store): AgentReaderPort => ({
  knows: (agent, id) => Promise.resolve(store.knows(agent, id)),
  waiting: (agent, thread) => Promise.resolve(store.of(agent).filter((one) => one.thread === thread).length),
  ask: (question) => Promise.resolve(store.ask({ ...question, choices: [...question.choices] }).id),
  answer: (id, answer) => store.answer(id, answer),
  heard: (id, patience, signal) => store.heard(id, patience, signal),
  asked: (on) => Promise.resolve(store.onAsked(on)),
  gone: (id, signal) => store.gone(id, signal),
  hear: (on) => {
    told.push(on)
    return Promise.resolve(() => undefined)
  },
})
providePort('agents.reader', portOver(asking))
const PROVIDER: Provider = { id: 'p1', kind: 'compatible', name: 'Fake', model: '', baseUrl: 'http://fake' }
type Args = Record<string, unknown>
const COLOUR = { kind: 'choice', message: 'Which colour?', choices: ['Blue', 'Red'] }
let asks: Args[] = []
let round = 0
let sent: unknown[] = []
const stream = (choice: unknown) => new Response(`data: ${JSON.stringify({ choices: [choice] })}\n\ndata: [DONE]\n\n`)
vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
  if (url.includes('/models')) return Promise.resolve(Response.json({ data: [{ id: 'm', context_length: 90_000 }] }))
  sent.push(JSON.parse(init.body as string))
  if (round++) return Promise.resolve(stream({ delta: { content: 'Done.' }, finish_reason: 'stop' }))
  const tool_calls = asks.map((args, index) => ({
    index,
    id: `c${index}`,
    function: { name: 'ask_reader', arguments: JSON.stringify(args) },
  }))
  return Promise.resolve(stream({ delta: { tool_calls }, finish_reason: 'tool_calls' }))
})
const callOf = (args: Args, thread: string, agent = 'orden-p1', builtIn = true) => ({
  verb: 'ask_reader',
  args,
  caller: callerOf({ id: agent, name: 'Fake', scopes: ['ask'], mode: 'unsupervised', built_in: builtIn }, thread),
})
const called: Args[] = []
async function tool(args: Args, thread: string): Promise<ToolOutput> {
  called.push(args)
  try {
    const said = await askReader(callOf(args, thread))
    const result = 'result' in said ? said.result : null
    return outputIn({
      content: [{ type: 'text', text: JSON.stringify(result) }],
      _meta: { 'so.orden.Orden/answer': { status: 'ok', result } },
    })
  } catch (error) {
    return { text: String(error), images: [], error: true }
  }
}
function start(...questions: Args[]) {
  asks = questions
  const engine = createApiEngine({
    provider: () => PROVIDER,
    answers: crateAnswers,
    tools: {
      list: () =>
        Promise.resolve({ instructions: '', tools: [{ name: 'ask_reader', description: '', inputSchema: {} }] }),
      context: () => Promise.resolve(''),
      call: (_provider, _mode, _name, args, thread) => tool(args as Args, thread?.id ?? ''),
    },
  })
  const thread: Thread = newThread('Notes', 'p1', 'm', 'auto', 'approve')
  thread.always = ['ask_reader']
  const states: string[] = []
  const stopper = new AbortController()
  const hear = (event: EngineEvent) => {
    if (event.type === 'part' && event.part.kind === 'tool') states.push(event.part.state)
  }
  const ended = engine.send(thread, { text: 'go', attachments: [] }, hear, stopper.signal)
  const parts = () => (thread.turns.at(-1)?.parts ?? []).flatMap((part) => (part.kind === 'tool' ? [part] : []))
  const card = async (at = 0) => {
    await vi.waitFor(() => expect(parts()[at]).toMatchObject({ state: 'asking' }))
    return parts()[at]?.result
  }
  return { thread, states, stopper, ended, parts, card }
}
beforeEach(() => {
  round = 0
  sent = []
  called.length = 0
  unshown.length = 0
})
afterEach(() => {
  vi.useRealTimers()
  for (const one of asking.waiting) asking.answer(one.id, null)
})
test('an API chat shows the question in its call and goes on with the answer given there', async () => {
  const { ended, card, parts, states } = start(COLOUR)
  const result = await card()
  expect(result?.questions).toMatchObject([
    { question: 'Which colour?', options: [{ label: 'Blue' }, { label: 'Red' }] },
  ])
  const id = result?.approval ?? ''
  await replyTo(id, [['Green']])
  await ended
  expect(parts()[0]).toMatchObject({ state: 'ok' })
  expect(parts()[0]?.result?.text).toContain('"answer":"Green"')
  expect(asking.waiting).toEqual([])
  expect(unshown).toEqual([`ask-${id}`])
  expect(states.filter((one) => one === 'asking')).toHaveLength(1)
})
test('an answer from the Agents panel or the notification takes the card away', async () => {
  const { ended, card, parts } = start(COLOUR)
  const id = (await card())?.approval ?? ''
  asking.answer(id, 'Red')
  await replyTo(id, [['Blue']])
  await ended
  expect(parts()[0]?.result?.text).toContain('"answer":"Red"')
})
test('two questions at once stand in their own calls', async () => {
  const { ended, card } = start(COLOUR, { kind: 'text', message: 'Which name?', placeholder: 'Ada' })
  const [first, second] = [await card(0), await card(1)]
  expect(first?.questions?.[0]?.question).toBe('Which colour?')
  expect(second?.questions).toEqual([{ question: 'Which name?', header: '', options: [], placeholder: 'Ada' }])
  await replyTo(second?.approval ?? '', [['Grace']])
  await replyTo(first?.approval ?? '', null)
  await ended
  expect(JSON.stringify(sent[1])).toContain('Grace')
  expect(JSON.stringify(sent[1])).toContain('dismissed')
})
test('a question nobody answered in its wait stays one card, without asking again, until it is answered', async () => {
  const { ended, card, states, parts } = start({ ...COLOUR, wait_ms: 1 })
  const id = (await card())?.approval ?? ''
  await new Promise((done) => setTimeout(done, 60))
  expect(called).toHaveLength(1)
  expect(states.at(-1)).toBe('asking')
  asking.keepOnly(new Set())
  expect(parts()[0]).toMatchObject({ state: 'asking' })
  await replyTo(id, [['Blue']])
  await ended
  expect(called).toEqual([{ ...COLOUR, wait_ms: 1 }, { id }])
  expect(parts()[0]?.result?.text).toContain('"answer":"Blue"')
})
test.each([1, 60_000])('Stop ends the question everywhere (asked with a wait of %i ms)', async (wait_ms) => {
  const { ended, card, stopper, parts, thread } = start({ ...COLOUR, wait_ms })
  await card()
  if (wait_ms === 1) await new Promise((done) => setTimeout(done, 30))
  stopper.abort()
  await ended
  expect(asking.waiting).toEqual([])
  expect(parts().some((one) => one.state === 'asking')).toBe(false)
  expect(thread.turns.at(-1)?.parts.at(-1)).toMatchObject({ kind: 'notice', code: 'stopped' })
})
test('a question ends dismissed after a day, as an approval does', async () => {
  vi.useFakeTimers()
  const one = asking.ask({
    agent: 'orden-p1',
    thread: 't',
    kind: 'text',
    message: 'There?',
    choices: [],
    placeholder: null,
  })
  const gone = asking.gone(one.id, new AbortController().signal)
  await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
  await gone
  expect(asking.waiting).toEqual([])
})
test('a question of another agent, another chat or an agent outside Orden is never a card here', async () => {
  const { ended, card, parts, thread } = start({ ...COLOUR, message: 'Mine?' })
  const mine = (await card())?.approval
  const theirs = [
    callOf({ ...COLOUR, wait_ms: 1 }, thread.id, 'orden-p2'),
    callOf({ ...COLOUR, wait_ms: 1 }, 'other'),
    callOf({ ...COLOUR, wait_ms: 1 }, thread.id, 'orden-p1', false),
  ]
  for (const one of theirs) await askReader(one)
  expect(parts().map((one) => one.result?.approval)).toEqual([mine])
  expect(asking.waiting.map((one) => one.thread)).toEqual([thread.id, thread.id, 'other', undefined])
  await replyTo(mine ?? '', null)
  await ended
})
test('saying yes to a question as if it were an approval answers nothing', async () => {
  const { ended, card, parts } = start(COLOUR)
  const id = (await card())?.approval ?? ''
  await crateAnswers.answer(id, true, true)
  expect(parts()[0]).toMatchObject({ state: 'asking' })
  await crateAnswers.answer(id, false)
  await ended
  expect(parts()[0]?.result?.text).toContain('dismissed')
})
test('a question is open in every window, answered once from any of them, and goes with its own window', async () => {
  vi.resetModules()
  const { asking: there } = await import('../src/lib/agents/src/ui/asking.svelte')
  const { windows } = await import('../src/lib/platform/src/api')
  expect(there).not.toBe(asking)
  const ask = (store: Store) =>
    store.ask({ agent: 'a', thread: 't', kind: 'text', message: 'Where?', choices: [], placeholder: null })
  const one = ask(asking)
  await vi.waitFor(() => expect(there.waiting).toMatchObject([{ id: one.id, thread: 't' }]))
  const heard = asking.heard(one.id, 60_000)
  there.answer(one.id, 'Here')
  asking.answer('ask_nobody', 'x')
  expect(await heard).toEqual({ answer: 'Here' })
  expect([asking.waiting, there.waiting]).toEqual([[], []])
  const two = ask(asking)
  await vi.waitFor(() => expect(there.waiting).toHaveLength(1))
  asking.answer(two.id, 'Mine')
  await vi.waitFor(() => expect(there.waiting).toEqual([]))
  ask(there)
  await vi.waitFor(() => expect(asking.waiting).toHaveLength(1))
  windows.say('bye')
  await vi.waitFor(() => expect(asking.waiting).toEqual([]))
})
