import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import type { Thread, Turn } from '../../ai-providers/src/api'
import type { Panel } from '../src/api'
import { fakeLocks } from '../../../../test/fake-locks'

const shelf = vi.hoisted(() => new Map<string, string>())
const place = vi.hoisted(() => ({
  spaces: [{ id: 'work', name: 'Work', root: '/notes/Work' }],
  activeSpace: { id: 'work', name: 'Work', root: '/notes/Work' },
  activeSpaceId: 'work',
  active: null,
  notes: [],
  documents: [],
  panes: { focusedId: '' },
  fileOps: { follow: () => () => undefined },
  windowSlot: 0,
  spacesKnown: () => Promise.resolve(),
  leftOutOf: () => [],
  noteText: () => Promise.resolve(null),
}))
const engine = vi.hoisted(() => ({
  asked: [] as string[],
  reached: 0,
  provided: true,
  context: () => Promise.resolve(),
  answer: () => Promise.resolve(new Response()),
}))
const { waitFor } = vi
vi.mock('../../workspace/src/api', () => ({ workspace: place }))
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  isDesktop: true,
  invoke: async (command: string, { id, body }: { id: string; body: string }) => {
    if (command === 'ai_agent_context') {
      engine.reached++
      await engine.context()
    }
    if (command === 'ai_thread_write') shelf.set(id, body)
    if (command === 'ai_threads_list') return [...shelf.values()].map((one) => JSON.parse(one) as object)
    return command === 'ai_thread_read' ? (shelf.get(id) ?? null) : null
  },
}))
vi.mock('../../ai-providers/src/api', async () => {
  const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake', baseUrl: 'http://fake' }
  return {
    ai: { providerFor: () => provider, provider: () => (engine.provided ? provider : null) },
    providerFetch: async (url: string, { body }: { body?: string }) => {
      if (url.includes('/models')) return Response.json({ data: [{ id: 'm' }] })
      const { messages } = JSON.parse(String(body)) as { messages: { role: string; content: string }[] }
      engine.asked.push(messages.filter((one) => one.role === 'user').at(-1)?.content ?? '')
      return await engine.answer()
    },
  }
})
const nothing = { front: null, selection: '' }
const turn = (role: 'you' | 'model', text: string): Turn => ({
  id: crypto.randomUUID(),
  role,
  at: 1,
  parts: role === 'you' ? [] : [{ kind: 'text', text }],
  ...(role === 'you' ? { draft: { text, attachments: [] } } : {}),
})
function answered(): Response {
  const choices = [{ delta: { content: 'Herons fish.' } }, { delta: {}, finish_reason: 'stop' }]
  return new Response(
    choices.map((one) => `data: ${JSON.stringify({ choices: [one] })}\n\n`).join('') + 'data: [DONE]\n\n',
  )
}
const bodyOf = (id: string) => shelf.get(id) ?? ''
async function start() {
  const { chat } = await (await import('../src/api')).chatStore()
  flushSync()
  await waitFor(() => expect(chat.thread?.turns.length).toBeGreaterThan(0))
  const thread = chat.thread!
  const { id } = thread
  const say = (text: string) => {
    chat.text = text
    chat.submit(nothing)
  }
  const idle = () => waitFor(() => expect(chat.running).toEqual([]))
  const everywhere = () => [bodyOf(id), chat.text, JSON.stringify([chat.queued, chat.threadOf(id)?.turns])].join('|')
  const isKept = (words: string) => waitFor(() => expect(everywhere()).toContain(words))
  return { chat, thread, id, say, idle, everywhere, isKept }
}
function lockElsewhere(id: string, how: LockOptions = {}): Promise<() => void> {
  return new Promise((held) => {
    navigator.locks
      .request(`orden-ai-answer:${id}`, how, () => new Promise<void>((free) => held(free)))
      .catch(() => undefined)
  })
}
async function commandsOf(panel: Panel) {
  const { commands } = await (await import('../src/api')).chatCommands()
  return (name: string, args: string, thread: Thread) =>
    commands(panel)
      .find((one) => one.name === name)
      ?.run({ args, thread, panel })
}
const windows = new BroadcastChannel('orden:windows')
function askedElsewhere(id: string, text: string): void {
  const body = JSON.parse(bodyOf(id)) as Thread
  body.turns.push(turn('you', text))
  shelf.set(id, JSON.stringify(body))
  windows.postMessage({ kind: 'thread-written', from: 'window-b', id })
}
beforeEach(() => {
  vi.resetModules()
  shelf.clear()
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('indexedDB', new IDBFactory())
  Object.defineProperty(navigator, 'locks', { value: fakeLocks(), configurable: true })
  Object.assign(engine, { asked: [], reached: 0, provided: true })
  engine.context = () => Promise.resolve()
  engine.answer = () => Promise.resolve(answered())
  const thread = { id: 'plan', space: 'work', title: 'Plan', provider: 'p', model: 'm', updated: 1 }
  shelf.set('plan', JSON.stringify({ ...thread, turns: [{ ...turn('you', 'old question'), id: 'u1' }] }))
  localStorage.setItem('orden:ai-sidebar', JSON.stringify({ last: 'plan' }))
})
test('a loop goes on from what another window asked in its chat', async () => {
  const { chat, thread, id } = await start()
  await chat.turn(thread, 'loop one')
  askedElsewhere(id, 'typed in window B')
  await waitFor(() => expect(JSON.stringify(chat.turns)).toContain('typed in window B'))
  await chat.turn(thread, 'loop two')
  await waitFor(() => expect(bodyOf(id)).toContain('loop two'))
  expect(bodyOf(id)).toContain('typed in window B')
})
test('a command that ends after its chat was left and asked in again writes on what the chat holds', async () => {
  const { chat, thread, id, say, idle } = await start()
  const run = await commandsOf(chat)
  chat.newThread()
  await waitFor(() => expect(chat.threadOf(id)).toBeNull())
  askedElsewhere(id, 'typed in window B')
  await waitFor(() => expect(JSON.stringify(thread.turns)).toContain('typed in window B'))
  await chat.openThread(id)
  expect(chat.thread).toBe(thread)
  say('My long new message')
  await waitFor(() => expect(bodyOf(id)).toContain('Herons fish.'))
  await idle()
  await run('autocompact', '80', thread)
  await waitFor(() => expect(bodyOf(id)).toContain('"code":"command"'))
  expect(bodyOf(id)).toContain('typed in window B')
  expect(bodyOf(id)).toContain('My long new message')
})
test('a rewind sheet opened before another window asked in the chat takes nothing of it away', async () => {
  const { chat, thread, id } = await start()
  askedElsewhere(id, 'typed in window B')
  await waitFor(() => expect(JSON.stringify(chat.turns)).toContain('typed in window B'))
  const { review } = await import('../src/late')
  await review.rewind(thread, 'u1', 'notes', chat)
  expect(bodyOf(id)).toContain('typed in window B')
})
test('words steered in while the hold on the answer goes to another window are sent after it', async () => {
  const { chat, id, say, idle } = await start()
  const free = await lockElsewhere(id)
  say('first')
  chat.text = 'steered words'
  chat.steer()
  await idle()
  expect(chat.queue.map((one) => one.text)).toEqual(['first', 'steered words'])
  free()
  await waitFor(() => expect(engine.asked).toEqual(['first', 'steered words']))
})
test('Stop before the hold on the answer was refused sends nothing once the other window ends', async () => {
  const { chat, id, say, idle } = await start()
  const free = await lockElsewhere(id)
  say('stopped one')
  chat.stop()
  await idle()
  free()
  await waitFor(() => expect(chat.answers({ id })).toBe(false))
  expect(chat.queue.map((one) => one.text)).toEqual(['stopped one'])
  expect(engine.asked).toEqual([])
})
test('a message whose hold was taken away before it was first written is sent again', async () => {
  const { chat, id, say } = await start()
  let go: () => void = () => undefined
  engine.context = () => new Promise((resolve) => (go = resolve))
  say('words of mine')
  await waitFor(() => expect(engine.reached).toBe(1))
  const free = await lockElsewhere(id, { steal: true })
  await waitFor(() => expect([chat.answers({ id }), chat.running]).toEqual([true, []]))
  go()
  engine.context = () => Promise.resolve()
  free()
  await waitFor(() => expect(bodyOf(id)).toContain('Herons fish.'))
  expect(engine.asked).toEqual(['words of mine'])
  expect(bodyOf(id).split('words of mine')).toHaveLength(2)
})
test.each(['with a draft in the field', 'with another chat in front by then'])(
  'an edit that could not be made gives its words back, %s',
  async (how) => {
    const { chat, id, isKept } = await start()
    onTestFinished(await lockElsewhere(id))
    chat.text = 'my long draft'
    chat.startEdit('u1')
    chat.resend('edited words')
    if (how.includes('another')) chat.newThread()
    await isKept('edited words')
    expect(chat.text).toContain('my long draft')
    expect(engine.asked).toEqual([])
  },
)
test('an edit is sent, and one stopped on its way is given back instead', async () => {
  const { chat, id, idle } = await start()
  chat.startEdit('u1')
  chat.resend('stopped words')
  chat.stop()
  await waitFor(() => expect(chat.text).toBe('stopped words'))
  expect([engine.asked, chat.turns.map((one) => one.id)]).toEqual([[], ['u1']])
  await idle()
  chat.text = ''
  chat.startEdit('u1')
  chat.resend('edited words')
  await waitFor(() => expect(bodyOf(id)).toContain('edited words'))
})
test('a rewound message goes before the draft in the field, and Redo takes only it away', async () => {
  const { chat, thread } = await start()
  chat.text = 'my long draft'
  const { review } = await import('../src/late')
  await review.rewind(thread, 'u1', 'conversation', chat)
  expect(chat.text).toBe('old question\n\nmy long draft')
  await review.putBack(thread, chat)
  expect(chat.text).toBe('my long draft')
  expect(thread.turns.map((one) => one.id)).toEqual(['u1'])
})
test('what was not sent in a side chat goes when its chat is deleted', async () => {
  const { thread, id } = await start()
  const { side } = await import('../src/late')
  const unsent = () => [side.now.question, side.now.texts.map((one) => one.label)]
  side.aside(thread)
  side.now.question = 'Half a thought'
  side.take('Birds', 'They rest.')
  expect(unsent()).toEqual(['Half a thought', ['Birds']])
  windows.postMessage({ kind: 'thread-deleted', from: 'window-b', id, space: 'work' })
  await waitFor(() => expect(side.of).toBeNull())
  side.aside(thread)
  expect(unsent()).toEqual(['', []])
})
const wordless = (why: string) =>
  new Response(`data: {"choices":[{"delta":{},"finish_reason":"${why}"}]}\n\ndata: [DONE]\n\n`)
test.each([
  ['offline', () => Response.json({ error: { message: 'offline' } }, { status: 400 })],
  ['Declined', () => wordless('content_filter')],
  ['Length limit', () => wordless('length')],
])('Ask again that brings no answer leaves the one that was there and says why: %s', async (why, answer) => {
  const { chat, id, say, idle } = await start()
  say('What do herons eat?')
  await waitFor(() => expect(bodyOf(id)).toContain('Herons fish.'))
  await idle()
  engine.answer = () => Promise.resolve(answer())
  chat.retry()
  await waitFor(() => expect(chat.trouble).toBe(why))
  await idle()
  expect(JSON.stringify(chat.turns)).toContain('Herons fish.')
  expect(bodyOf(id)).toContain('Herons fish.')
})
test('a command with a mode of its own waits with its words when it could not be sent, and goes to its own chat', async () => {
  const { chat, thread, id, idle } = await start()
  engine.provided = false
  const run = await commandsOf(chat)
  chat.newThread()
  await run('today', 'with a swim', thread)
  await idle()
  expect(chat.queued[id]).toMatchObject([
    { text: expect.stringContaining('with a swim') as string, once: { mode: 'auto' } },
  ])
  await run('explain', '', thread)
  await waitFor(() => expect(chat.queued[id]).toHaveLength(2))
  expect(chat.text).toBe('')
})
