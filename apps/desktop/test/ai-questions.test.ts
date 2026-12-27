import { beforeEach, expect, test, vi } from 'vitest'
import type { Provider, Thread, ToolOutput } from '../src/lib/ai-providers/src/api'
import type { AgentQuestion } from '../src/lib/agent-protocol/src/api'

vi.mock('../src/lib/platform/src/tauri', () => ({
  isNative: false,
  isDesktop: true,
  invoke: (command: string, args: { id: string; answer: string | null }) =>
    command === 'agents_reply' ? crate.reply(args.id, args.answer) : Promise.resolve(null),
}))
vi.mock('../src/lib/ai-providers/src/fetching', () => ({
  providerFetch: (url: string, init: RequestInit) => fetch(url, init),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    label: 'main',
    listen: (_event: string, then: (event: { payload: unknown }) => void) => crate.hear((payload) => then({ payload })),
  }),
}))
const { FakeCrate } = await import('../src/lib/agents/src/fake')
const crate = new FakeCrate()
const { createApiEngine } = await import('../src/lib/ai-chat/src/chat/engine')
const { crateAnswers, replyTo } = await import('../src/lib/ai-chat/src/chat/approvals')
const { newThread } = await import('../src/lib/ai-chat/src/chat/threads')
const { outputIn } = await import('../src/lib/ai-chat/src/chat/tools')
interface Args {
  id?: string
  kind?: AgentQuestion['kind']
  message?: string
  choices?: string[]
  placeholder?: string
  wait_ms?: number
}
const PROVIDER: Provider = { id: 'p1', kind: 'compatible', name: 'Fake', model: '', baseUrl: 'http://fake' }
const COLOUR: Args = { kind: 'choice', message: 'Which colour?', choices: ['Blue', 'Red'] }
let asks: Args[] = []
let sent: unknown[] = []
const called: Args[] = []
let earlier: (thread: string) => void = () => undefined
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
const put = ({ kind = 'text', message = '', choices = [], placeholder }: Args, thread?: string, agent = 'orden-p1') =>
  crate.question({
    agent,
    kind,
    message,
    choices,
    ...(thread ? { thread } : {}),
    ...(placeholder ? { placeholder } : {}),
  })
const given = (id: string) => crate.asked.find((one) => one.command === 'reply' && one.args[0] === id)?.args[1]
const waiting = () => crate.overview.questions
async function tool(args: Args, thread: string): Promise<ToolOutput> {
  called.push(args)
  earlier(thread)
  const id = args.id ?? put(args, thread).id
  if (args.wait_ms !== 1) await vi.waitFor(() => expect(given(id)).not.toBeUndefined(), { timeout: 60_000 })
  const answer = given(id)
  const said = answer === null ? { dismissed: true } : { answer }
  const result = { id, ...(answer === undefined ? { waiting: true } : said) }
  return outputIn({
    content: [{ type: 'text', text: JSON.stringify(result) }],
    _meta: { 'so.orden.Orden/answer': { status: 'ok', result } },
  })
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
  crate.overview.questions = []
  crate.asked.length = 0
  sent = []
  called.length = 0
  earlier = () => undefined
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
  expect(waiting()).toEqual([])
})
test('an answer from the panel or another window ends the card, and a yes as to an approval is no answer', async () => {
  const { ended, card, parts, text } = start(COLOUR)
  const { id } = await card()
  await crateAnswers.answer(id, true, true)
  expect(parts()[0]).toMatchObject({ state: 'asking' })
  await crate.reply(id, 'Red')
  await ended
  expect(text()).toContain('"answer":"Red"')
})
test('a question nobody answered in its wait stays one card, without asking again, until it is answered', async () => {
  const { ended, card, parts, text } = start({ ...COLOUR, wait_ms: 1 })
  const { id } = await card()
  expect([called.length, parts().map((one) => one.state)]).toEqual([1, ['asking']])
  await replyTo(id, [['Blue']])
  await ended
  expect(called).toEqual([{ ...COLOUR, wait_ms: 1 }, { id }])
  expect(text()).toContain('"answer":"Blue"')
})
test.each([1, 60_000])('Stop ends the question everywhere (asked with a wait of %i ms)', async (wait_ms) => {
  const { ended, card, stopper, parts, thread } = start({ ...COLOUR, wait_ms })
  await card()
  stopper.abort()
  await ended
  await vi.waitFor(() => expect(waiting()).toEqual([]))
  expect(parts().filter((one) => one.state === 'asking')).toEqual([])
  expect(thread.turns.at(-1)?.parts.at(-1)).toMatchObject({ kind: 'notice', code: 'stopped' })
})
test('a question of another agent, another chat or an agent outside Orden is never a card here', async () => {
  earlier = (thread) => {
    put(COLOUR, thread, 'orden-p2')
    put(COLOUR, 'other')
    put(COLOUR)
  }
  const { ended, card, thread } = start(COLOUR)
  const { id } = await card()
  expect(waiting().find((one) => one.id === id)).toMatchObject({ agent: 'orden-p1', thread: thread.id })
  await replyTo(id, null)
  await ended
})
