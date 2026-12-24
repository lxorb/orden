import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'

const shelf = vi.hoisted(() => new Map<string, string>())
const place = vi.hoisted(() => ({
  spaces: [{ id: 'work', name: 'Work', root: '/notes/Work' }],
  activeSpace: { id: 'work', name: 'Work', root: '/notes/Work' },
  activeSpaceId: 'work',
  active: null,
  notes: [],
  documents: [],
  fileOps: { follow: () => () => undefined },
  windowSlot: 0,
  spacesKnown: () => Promise.resolve(),
  leftOutOf: () => [],
  noteText: () => Promise.resolve(null),
}))
const shut = vi.hoisted(() => new Set<string>())
const engine = vi.hoisted(() => ({
  asked: [] as string[],
  reached: 0,
  begins: true,
  end: (): void => undefined,
  context: () => Promise.resolve(),
  answer: () => new Promise<Response>(() => undefined),
}))
vi.mock('../../workspace/src/api', () => ({ workspace: place, agentMarks: { open: null } }))
vi.mock('../../protect/src/api', () => ({
  noteBehind: () => null,
  protection: { any: true, agentsMay: (path?: string) => !path || !shut.has(path), agentsMayAll: () => true },
}))
vi.mock('../../sharing/src/api', () => ({ reachedByOthers: () => false, reachedByOthersIn: () => false }))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<object>()),
  isNative: true,
  isDesktop: true,
  invoke: async (command: string, { id, body }: { id: string; body: string }) => {
    if (command === 'ai_agent_context') await engine.context()
    if (command === 'ai_thread_write') shelf.set(id, body)
    if (command === 'ai_thread_delete') shelf.delete(id)
    if (command === 'ai_threads_list') return [...shelf.values()].map((one) => JSON.parse(one) as object)
    return command === 'ai_thread_read' ? (shelf.get(id) ?? null) : null
  },
}))
vi.mock('../../ai-providers/src/api', async (original) => {
  const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake', baseUrl: 'http://fake' }
  return {
    ...(await original<object>()),
    ai: { providerFor: () => provider, provider: () => provider },
    providerFetch: async (url: string, { body }: { body?: string }) => {
      if (url.includes('/models')) return Response.json({ data: [{ id: 'm' }] })
      const { messages } = JSON.parse(String(body)) as { messages: { role: string; content: string }[] }
      engine.asked.push(messages.filter((one) => one.role === 'user').at(-1)?.content ?? '')
      return await engine.answer()
    },
  }
})
vi.mock('../../ui-kit/src/api', async (original) => ({
  ...(await original<object>()),
  prompt: { confirm: () => Promise.resolve(true) },
}))
function answered(): Response {
  const choices = [{ delta: { content: 'Herons fish.' } }, { delta: {}, finish_reason: 'stop' }]
  return new Response(
    choices.map((one) => `data: ${JSON.stringify({ choices: [one] })}\n\n`).join('') + 'data: [DONE]\n\n',
  )
}
engine.context = () => {
  engine.reached++
  return engine.begins ? Promise.resolve() : new Promise(() => undefined)
}
engine.answer = () => new Promise((give) => (engine.end = () => give(answered())))
const nothing = { front: null, selection: '' }
async function start(slot = place.windowSlot, locks = fakeLocks()) {
  vi.resetModules()
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true })
  place.windowSlot = slot
  const { chat } = await (await import('../src/api')).chatStore()
  flushSync()
  const say = (text: string) => {
    chat.text = text
    chat.submit(nothing)
  }
  const quit = async () => {
    const { writeOwed, written } = await import('../../parting/src/api')
    await vi.waitFor(async () => {
      flushSync()
      writeOwed()
      await written()
      expect((await onDisk()).sort()).toEqual(texts(chat.waiting()).sort())
    })
  }
  return { chat, say, quit }
}
async function onDisk(): Promise<string[]> {
  const { owed } = await import('../../held-database/src/api')
  return (await owed<{ text: string }>('ai-waiting').of('chats')).map((one) => one.value.text)
}
async function busyWith(...queued: string[]) {
  const app = await start()
  await vi.waitFor(() => expect(app.chat.thread).not.toBeNull())
  app.say('first')
  await vi.waitFor(() => expect(app.chat.turns).toHaveLength(2))
  for (const one of queued) app.say(one)
  return app
}
const texts = (list: readonly { text: string }[]) => list.map((one) => one.text)
beforeEach(() => {
  shelf.clear()
  shut.clear()
  place.windowSlot = 0
  localStorage.clear()
  sessionStorage.clear()
  Object.assign(engine, { asked: [], reached: 0, begins: true })
  vi.stubGlobal('indexedDB', new IDBFactory())
})
test('messages that waited and the words in the field are back after a start, and none is sent by itself (lxorb/orden-issues#2551)', async () => {
  const before = await busyWith('second', 'third')
  before.chat.text = 'half a thou'
  await before.quit()
  const { chat, say } = await start()
  await vi.waitFor(() => expect(texts(chat.queue)).toEqual(['second', 'third']))
  expect(chat.text).toBe('half a thou')
  expect(chat.thread?.id).toBe(before.chat.thread?.id)
  chat.retry()
  await vi.waitFor(() => expect(engine.asked).toEqual(['first', 'first']))
  engine.end()
  await vi.waitFor(() => expect(chat.busy).toBe(false))
  expect(texts(chat.queue)).toEqual(['second', 'third'])
  say('go on')
  for (const sent of ['go on', 'second', 'third']) {
    await vi.waitFor(() => expect(engine.asked.at(-1)).toBe(sent))
    engine.end()
  }
  await vi.waitFor(() => expect(chat.busy).toBe(false))
  expect(engine.asked).toEqual(['first', 'first', 'go on', 'second', 'third'])
})
test('words a start could not read are read before the next ones are kept', async () => {
  const before = await busyWith()
  before.chat.text = 'half a thou'
  await before.quit()
  const known = vi.spyOn(place, 'spacesKnown').mockRejectedValueOnce(new Error('not yet'))
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(known).toHaveBeenCalled())
  await vi.waitFor(() => expect(chat.thread).not.toBeNull())
  expect(chat.text).toBe('')
  chat.text = 'and more'
  await quit()
  expect(chat.text).toBe('half a thou\n\nand more')
  expect(await onDisk()).toEqual(['half a thou\n\nand more'])
})
test('words typed for a chat not begun yet come back to an empty chat', async () => {
  const before = await busyWith()
  before.chat.newThread()
  before.chat.text = 'something else'
  await before.quit()
  const { chat } = await start()
  await vi.waitFor(() => expect(chat.text).toBe('something else'))
  await vi.waitFor(() => expect(chat.heads).toHaveLength(1))
  expect(chat.turns).toEqual([])
})
test('a message on its way waits after a start until its chat holds it on disk', async () => {
  const before = await busyWith()
  await before.quit()
  expect(await onDisk()).toEqual([])
  engine.end()
  await vi.waitFor(() => expect(before.chat.busy).toBe(false))
  engine.begins = false
  before.say('asked just now')
  await vi.waitFor(() => expect(engine.reached).toBe(2))
  await before.quit()
  const { chat } = await start()
  await vi.waitFor(() => expect(texts(chat.queue)).toEqual(['asked just now']))
})
test('a message its chat holds on disk does not wait too, though its row is still there', async () => {
  const before = await busyWith()
  await before.quit()
  engine.end()
  await vi.waitFor(() => expect(before.chat.busy).toBe(false))
  before.say('second')
  await vi.waitFor(async () => expect(await onDisk()).toEqual(['second']))
  await vi.waitFor(() => expect([...shelf.values()].join()).toContain('second'))
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(chat.turns).toHaveLength(4))
  expect([chat.queue, chat.text]).toEqual([[], ''])
  await quit()
  expect(await onDisk()).toEqual([])
})
test('messages answered while the disk takes no chat wait until their chat is written, each of them', async () => {
  const { chat, say, quit } = await busyWith()
  const full = vi.spyOn(shelf, 'set').mockImplementation(() => {
    throw new Error('the disk is full')
  })
  onTestFinished(() => full.mockRestore())
  engine.end()
  await vi.waitFor(() => expect(chat.busy).toBe(false))
  for (const [at, sent] of ['second', 'third'].entries()) {
    say(sent)
    await vi.waitFor(() => expect(engine.asked).toHaveLength(at + 2))
    engine.end()
    await vi.waitFor(() => expect(chat.busy).toBe(false))
  }
  expect(chat.queue).toEqual([])
  expect(texts(chat.waiting())).toEqual(['second', 'third'])
  full.mockRestore()
  await quit()
  expect(chat.waiting()).toEqual([])
})
test('a message sent is on the disk at once, before anything is gathered for it', async () => {
  engine.begins = false
  const { chat, quit, say } = await start()
  await quit()
  say('asked just now')
  flushSync()
  chat.waitingSoon.cancel()
  await vi.waitFor(async () => expect(await onDisk()).toEqual(['asked just now']))
})
test('words a page left before the disk had them are back, also when the next page is left before it read them (lxorb/orden-issues#2767)', async () => {
  const leave = async () => {
    const { settleUp, written } = await import('../../parting/src/api')
    settleUp()
    const left = Object.entries(localStorage)
    await written()
    for (const [key, value] of left) localStorage.setItem(key, value)
    vi.stubGlobal('indexedDB', new IDBFactory())
  }
  const { chat } = await busyWith('second')
  chat.text = 'half a thou'
  await leave()
  const known = vi.spyOn(place, 'spacesKnown').mockReturnValueOnce(new Promise(() => undefined))
  const next = await start()
  await vi.waitFor(() => expect(known).toHaveBeenCalled())
  next.chat.text = 'and more'
  await leave()
  const last = await start()
  await vi.waitFor(() => expect(texts(last.chat.queue)).toEqual(['second']))
  expect(last.chat.text).toBe('half a thou\n\nand more')
})
test('the first message of a chat that never reached the disk comes back to the field', async () => {
  engine.begins = false
  const before = await start()
  before.say('asked just now')
  await vi.waitFor(() => expect(engine.reached).toBe(1))
  before.chat.text = 'and then'
  await before.quit()
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(chat.text).toBe('asked just now\n\nand then'))
  await quit()
  expect(await onDisk()).toEqual(['asked just now\n\nand then'])
})
test('a window takes what a closed one left, and leaves an open one its own', async () => {
  place.windowSlot = 1
  const other = await busyWith('of the other')
  await other.quit()
  const locks = fakeLocks()
  void locks.request('orden:window:1', () => new Promise(() => undefined))
  const beside = await start(0, locks)
  await vi.waitFor(() => expect(beside.chat.heads).toHaveLength(1))
  expect(beside.chat.queued).toEqual({})
  const { chat, quit } = await start()
  await vi.waitFor(() => expect(texts(Object.values(chat.queued).flat())).toEqual(['of the other']))
  await quit()
  expect((await start(1)).chat.queued).toEqual({})
  expect(await onDisk()).toEqual(['of the other'])
})
test('a deleted chat leaves nothing that waited, and a note shut to agents is not written beside a message', async () => {
  shut.add('/notes/Work/Diary.md')
  const { chat, quit } = await busyWith()
  chat.chips = [{ kind: 'words', id: 'a', label: 'Diary', text: 'secret quote', from: '/notes/Work/Diary.md' }]
  chat.text = 'about it'
  chat.submit({
    front: { path: 'Diary.md', name: 'Diary.md', text: 'secret note' },
    selection: 'secret pick',
    picked: { path: '/notes/Work/Diary.md', shared: null },
  })
  await quit()
  const { owed } = await import('../../held-database/src/api')
  const kept = JSON.stringify(await owed('ai-waiting').of('chats'))
  expect(kept).toContain('about it')
  expect(kept).not.toContain('secret')
  await chat.remove()
  await quit()
  expect(await onDisk()).toEqual([])
})
const connections = new Set<IDBDatabase>()
const dead = new Set<IDBDatabase>()
const real = IDBDatabase.prototype.transaction
let refused = 0
IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<typeof real>) {
  connections.add(this)
  if (dead.has(this) && args[1] === 'readwrite') {
    refused++
    throw new Error('the page is gone')
  }
  return real.apply(this, args)
}
async function cutOff(name: string) {
  const { settleUp } = await import('../../parting/src/api')
  refused = 0
  const before = await onDisk()
  for (const one of connections) dead.add(one)
  settleUp()
  const left = Object.entries(localStorage)
  await new Promise((go) => setTimeout(go, 50))
  localStorage.clear()
  for (const [key, value] of left) localStorage.setItem(key, value)
  process.stdout.write(`\nD|${name}|refused ${String(refused)}|before ${JSON.stringify(before)}|after ${JSON.stringify(await onDisk())}|left ${JSON.stringify(left.filter(([key]) => key.includes('waiting')))}\n`)
}
test('PROBE1 a queued message taken away just before a reload stays away', async () => {
  const { chat, quit } = await busyWith('second', 'third')
  await quit()
  chat.unqueue(chat.queue[0]!.id)
  flushSync()
  await cutOff('P1')
  const next = await start()
  await vi.waitFor(() => expect(texts(next.chat.queue)).toContain('third'))
  expect(texts(next.chat.queue)).toEqual(['third'])
})
test('PROBE2 words sent just before a reload are not in the field too', async () => {
  const { chat, quit } = await busyWith()
  chat.text = 'and more'
  await quit()
  chat.submit(nothing)
  flushSync()
  await cutOff('P2')
  const next = await start()
  await vi.waitFor(() => expect(texts(next.chat.queue)).toContain('and more'))
  expect([next.chat.text, texts(next.chat.queue)]).toEqual(['', ['and more']])
})
test('PROBE3 control: words typed just before a reload are back', async () => {
  const { chat, quit } = await busyWith('second')
  await quit()
  chat.text = 'half'
  flushSync()
  await cutOff('P3')
  const next = await start()
  await vi.waitFor(() => expect(texts(next.chat.queue)).toEqual(['second']))
  expect(next.chat.text).toBe('half')
})
