import { type AgentHeard, providePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Provider, Thread, ToolOutput } from '../src/lib/ai-providers/src/api'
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
const told: ((event: AgentHeard) => void)[] = []
providePort('agents.reader', {
  knows: (agent, id, thread) => Promise.resolve(asking.knows(agent, id, thread)),
  waiting: (agent, thread) => Promise.resolve(asking.of(agent).filter((one) => one.thread === thread).length),
  ask: (question) => Promise.resolve(asking.ask({ ...question, choices: [...question.choices] }).id),
  answer: (id, answer) => asking.answer(id, answer),
  heard: (id, patience, signal) => asking.heard(id, patience, signal),
  asked: (on) => Promise.resolve(asking.onAsked(on)),
  gone: (id, signal) => asking.gone(id, signal),
  hear: (on) => {
    told.push(on)
    return Promise.resolve(() => undefined)
  },
})
type Args = Record<string, unknown>
const PROVIDER: Provider = { id: 'p1', kind: 'compatible', name: 'Fake', model: '', baseUrl: 'http://fake' }
const COLOUR = { kind: 'choice', message: 'Which colour?', choices: ['Blue', 'Red'] }
let asks: Args[] = []
let sent: unknown[] = []
const called: Args[] = []
const stream = (choice: unknown) => new Response(`data: ${JSON.stringify({ choices: [choice] })}\n\ndata: [DONE]\n\n`)
vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
  if (url.includes('/models')) return Promise.resolve(Response.json({ data: [{ id: 'm', context_length: 90_000 }] }))
  sent.push(JSON.parse(init.body as string))
  if (sent.length > 1) return Promise.resolve(stream({ delta: { content: 'Done.' }, finish_reason: 'stop' }))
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
  const tools = [{ name: 'ask_reader', description: '', inputSchema: {} }]
  const engine = createApiEngine({
    provider: () => PROVIDER,
    answers: crateAnswers,
    tools: {
      list: () => Promise.resolve({ instructions: '', tools }),
      context: () => Promise.resolve(''),
      call: (_provider, _mode, _name, args, thread) => tool(args as Args, thread.id),
    },
  })
  const thread: Thread = newThread('Notes', 'p1', 'm', 'auto', 'approve')
  const stopper = new AbortController()
  const ended = engine.send(thread, { text: 'go', attachments: [] }, () => undefined, stopper.signal)
  const parts = () => (thread.turns.at(-1)?.parts ?? []).flatMap((part) => (part.kind === 'tool' ? [part] : []))
  const card = async (at = 0) => {
    await vi.waitFor(() => expect(parts()[at]).toMatchObject({ state: 'asking' }))
    return { id: parts()[at]?.result?.approval ?? '', questions: parts()[at]?.result?.questions }
  }
  const text = (at = 0) => parts()[at]?.result?.text
  return { thread, stopper, ended, parts, card, text }
}
beforeEach(() => {
  sent = []
  called.length = 0
  unshown.length = 0
})
afterEach(() => {
  for (const one of asking.waiting) asking.answer(one.id, null)
})
test('questions stand in their own calls of the chat, which goes on once each is answered or put away', async () => {
  const { ended, card, parts, text } = start(COLOUR, { kind: 'text', message: 'Which name?', placeholder: 'Ada' })
  const [first, second] = [await card(0), await card(1)]
  expect(first.questions).toMatchObject([{ question: 'Which colour?', options: [{ label: 'Blue' }, { label: 'Red' }] }])
  expect(second.questions).toEqual([{ question: 'Which name?', header: '', options: [], placeholder: 'Ada' }])
  await replyTo(second.id, [['Grace']])
  await replyTo(first.id, null)
  await ended
  expect(parts().map((one) => one.state)).toEqual(['ok', 'ok'])
  expect([text(0), text(1)]).toEqual([expect.stringContaining('dismissed'), expect.stringContaining('Grace')])
  expect(JSON.stringify(sent[1])).toContain('Grace')
  expect(asking.waiting).toEqual([])
  expect(unshown.sort()).toEqual([`ask-${first.id}`, `ask-${second.id}`].sort())
})
test('the first answer counts, from the panel or the card, and a yes as to an approval is no answer', async () => {
  const { ended, card, parts, text } = start(COLOUR)
  const { id } = await card()
  await crateAnswers.answer(id, true, true)
  expect(parts()[0]).toMatchObject({ state: 'asking' })
  asking.answer(id, 'Red')
  await replyTo(id, [['Blue']])
  await ended
  expect(text()).toContain('"answer":"Red"')
})
test('a question nobody answered in its wait stays one card, without asking again, until it is answered', async () => {
  const { ended, card, parts, text } = start({ ...COLOUR, wait_ms: 1 })
  const { id } = await card()
  await new Promise((done) => setTimeout(done, 60))
  asking.keepOnly(new Set())
  expect([called.length, parts().map((one) => one.state)]).toEqual([1, ['asking']])
  await replyTo(id, [['Blue']])
  await ended
  expect(called).toEqual([{ ...COLOUR, wait_ms: 1 }, { id }])
  expect(text()).toContain('"answer":"Blue"')
})
test.each([1, 60_000])('Stop ends the question everywhere (asked with a wait of %i ms)', async (wait_ms) => {
  const { ended, card, stopper, parts, thread } = start({ ...COLOUR, wait_ms })
  await card()
  if (wait_ms === 1) await new Promise((done) => setTimeout(done, 30))
  stopper.abort()
  await ended
  expect([asking.waiting, parts().filter((one) => one.state === 'asking')]).toEqual([[], []])
  expect(thread.turns.at(-1)?.parts.at(-1)).toMatchObject({ kind: 'notice', code: 'stopped' })
})
test('a question of another agent, another chat or an agent outside Orden is never a card here', async () => {
  const { ended, card, parts, thread } = start({ ...COLOUR, message: 'Mine?' })
  const { id } = await card()
  const theirs = { ...COLOUR, wait_ms: 1 }
  await askReader(callOf(theirs, thread.id, 'orden-p2'))
  await askReader(callOf(theirs, 'other'))
  await askReader(callOf(theirs, thread.id, 'orden-p1', false))
  expect(parts().map((one) => one.result?.approval)).toEqual([id])
  expect(asking.waiting.map((one) => one.thread)).toEqual([thread.id, thread.id, 'other', undefined])
  await replyTo(id, null)
  await ended
})
const open = (store: typeof asking) =>
  store.ask({ agent: 'a', thread: 't', kind: 'text', message: 'Where?', choices: [], placeholder: null })
test('a question is open in every window, answered once from any of them, and goes with its own window', async () => {
  vi.resetModules()
  const { asking: there } = await import('../src/lib/agents/src/ui/asking.svelte')
  const { windows } = await import('../src/lib/platform/src/api')
  const one = open(asking)
  await vi.waitFor(() => expect(there.waiting).toMatchObject([{ id: one.id, thread: 't' }]))
  const heard = asking.heard(one.id, 60_000)
  there.answer(one.id, 'Here')
  expect(await heard).toEqual({ answer: 'Here' })
  expect([asking.waiting, there.waiting]).toEqual([[], []])
  asking.answer(open(asking).id, 'Mine')
  await vi.waitFor(() => expect(there.waiting).toEqual([]))
  open(there)
  await vi.waitFor(() => expect(asking.waiting).toHaveLength(1))
  windows.say('bye')
  await vi.waitFor(() => expect(asking.waiting).toEqual([]))
})
