import { elapse } from '../../../../../test/effects/settle'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import type { Draft, EngineEvent, Part, Thread, Turn } from '../../../ai-providers/src/api'
import type { Ended } from '../commands/types'

const { fakeLocks } = await import('../../../../../test/fake-locks')
const { waitFor } = vi
const { COMPACTED, compactionIn } = await import('../chat/transcript')
interface Line {
  name: string
  onmessage: ((event: { data: unknown }) => void) | null
  said: Record<string, unknown>[]
}
const lines = vi.hoisted(() => [] as Line[])
vi.stubGlobal(
  'BroadcastChannel',
  class {
    onmessage = null
    said: Record<string, unknown>[] = []
    constructor(readonly name: string) {
      lines.push(this)
    }
    postMessage = (message: Record<string, unknown>) => void this.said.push(message)
    addEventListener = () => undefined
    close = () => undefined
  },
)
const windowsLine = () => [...lines].reverse().find((one) => one.name === 'orden:windows')
const fromWindowB = (kind: string, what: Record<string, unknown>) =>
  windowsLine()?.onmessage?.({ data: { ...what, kind, from: 'window-b' } })
const toldOthers = (kind: string) => (windowsLine()?.said ?? []).filter((one) => one.kind === kind)
const reads = vi.hoisted(() => ({ count: 0, limit: Infinity }))
const readIds = vi.hoisted(() => [] as string[])
const kept = vi.hoisted(() => new Map<string, Map<string, { head: unknown; body: string }>>())
const stoppedCalls = vi.hoisted(() => [] as string[])
const goneCalls = vi.hoisted(() => [] as string[])
const deleted = vi.hoisted(() => [] as string[])
const refusing = vi.hoisted(() => ({ delete: false, write: false, after: null as Promise<void> | null }))
const slow = vi.hoisted(() => ({
  write: null as Promise<void> | null,
  read: null as Promise<void> | null,
  list: null as Promise<void> | null,
}))
const disk = vi.hoisted(() => ({ busy: new Set<Promise<unknown>>(), held: new Set<Promise<unknown>>() }))
const counted = vi.hoisted(() => <T>(answer: Promise<T>, held: boolean): Promise<T> => {
  const calls = held ? disk.held : disk.busy
  calls.add(answer)
  const done = () => void calls.delete(answer)
  answer.then(done, done)
  return answer
})
vi.mock('../../../platform/src/tauri', () => ({
  isNative: true,
  invoke: (command: string, args: Record<string, unknown>) => {
    if (command === 'agents_stop') stoppedCalls.push(String(args.thread))
    if (command === 'agents_stop' && args.gone === true) goneCalls.push(String(args.thread))
    const space = String(args.space)
    const shelf = kept.get(space) ?? new Map<string, { head: unknown; body: string }>()
    kept.set(space, shelf)
    if (command === 'ai_threads_list') {
      const heads = [...shelf.values()].map((one) => one.head)
      return counted(
        (slow.list ?? Promise.resolve()).then(() => heads),
        !!slow.list,
      )
    }
    if (command === 'ai_thread_read') {
      reads.count += 1
      readIds.push(String(args.id))
      if (reads.count > reads.limit) return new Promise(() => undefined)
      const body = shelf.get(String(args.id))?.body ?? null
      return counted(
        (slow.read ?? Promise.resolve()).then(() => body),
        !!slow.read,
      )
    }
    if (command === 'ai_thread_write') {
      if (refusing.write) return counted(Promise.reject(new Error('the disk is full')), false)
      const body = String(args.body)
      const write = () => void shelf.set(String(args.id), { head: JSON.parse(body), body })
      if (slow.write) return counted(slow.write.then(write), true)
      write()
      return counted(Promise.resolve(null), false)
    }
    if (command === 'ai_thread_delete') {
      if (refusing.delete) {
        refusing.delete = false
        const after = refusing.after
        return counted(
          (after ?? Promise.resolve()).then(() => Promise.reject(new Error('locked'))),
          !!after,
        )
      }
      shelf.delete(String(args.id))
      deleted.push(`${space}/${String(args.id)}`)
      return counted(Promise.resolve(null), false)
    }
    return counted(Promise.resolve(null), false)
  },
}))
const place = vi.hoisted(() => ({
  spaces: [
    { id: 'work', name: 'Work', root: '/notes/Work' },
    { id: 'home', name: 'Home', root: '/notes/Home' },
  ],
  activeSpaceId: 'work',
  notes: [],
  leftOutOf: () => [],
  noteText: () => Promise.resolve(null),
  noteFrom: vi.fn((_text: string, folder?: string) =>
    Promise.resolve<string | null>(folder ? `${folder}/Answer.md` : null),
  ),
  open: vi.fn(() => Promise.resolve()),
}))
const marks = vi.hoisted(() => ({ open: null, asks: [] as { id: string; thread: string; summary: string }[] }))
vi.mock('../../../workspace/src/api', () => ({ workspace: place, agentMarks: marks }))
vi.mock('../commands/found', () => ({
  fromOthers: () => Promise.resolve(false),
  fromOthersIn: () => Promise.resolve(false),
}))
vi.mock('../../../ai-providers/src/store.svelte', () => {
  const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' }
  return { ai: { providerFor: () => provider, provider: () => provider } }
})
const until = vi.hoisted(() => Date.now() + 3_600_000)
type Hear = (event: EngineEvent) => void
const limited = vi.hoisted(() => (thread: Thread, draft: Draft, on: Hear, _signal?: AbortSignal) => {
  const notice = { kind: 'notice', code: 'error', text: 'At its limit' } as const
  thread.turns.push({ id: crypto.randomUUID(), role: 'you', at: 1, parts: [], draft })
  thread.turns.push({ id: crypto.randomUUID(), role: 'model', at: 1, parts: [notice] })
  on({ type: 'limit', limit: { state: 'reached', until, untilWords: null } })
  on({ type: 'done', stop: 'error', error: notice.text })
  return Promise.resolve()
})
const listedNone = vi.hoisted(() => () => Promise.resolve([] as unknown[]))
const engine = vi.hoisted(() => ({
  models: listedNone,
  send: vi.fn(limited),
  steer: vi.fn((_thread: Thread, _text: string) => Promise.resolve(false)),
  compact: vi.fn((_thread: Thread, _focus: string | undefined, _signal: AbortSignal): Promise<object> =>
    Promise.reject(new Error('nothing to compact')),
  ),
  release: vi.fn((_thread: Thread) => undefined),
}))
vi.mock('./setup', () => ({ engineOf: () => Promise.resolve(engine) }))
const edits = vi.hoisted(() => [] as string[])
vi.mock('../review/index', () => ({
  editMessage: (_thread: unknown, turn: string, text: string, panel: { send(text: string): void }) => {
    edits.push(`${turn}:${text}`)
    panel.send(text)
    return Promise.resolve()
  },
}))
const gathering = vi.hoisted(() => ({ gate: Promise.resolve(), asked: 0 }))
vi.mock('./gather', async (importOriginal) => {
  const real = await importOriginal<typeof import('./gather')>()
  return {
    ...real,
    draftOf: async (...args: Parameters<typeof real.draftOf>) => {
      gathering.asked += 1
      await gathering.gate
      return real.draftOf(...args)
    },
  }
})
const ticking = vi.hoisted(() => ({
  answer: null as { id: string; ticked: boolean } | null,
  asked: [] as string[],
}))
const asksName = vi.hoisted(() => vi.fn<() => Promise<string | null>>())
vi.mock('../../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    ask: asksName,
    confirm: () => Promise.resolve(true),
    chooseTicking: (_: unknown, options: { title: string }) => {
      ticking.asked.push(options.title)
      return Promise.resolve(ticking.answer)
    },
  },
}))
async function launched() {
  vi.resetModules()
  const { chat } = await import('./chat.svelte')
  return chat
}
type Panel = Awaited<ReturnType<typeof launched>>
async function opened(spaces = ['work'], here = 'work') {
  const chat = await launched()
  chat.here(here)
  chat.know(spaces)
  return chat
}
function settled(): Promise<void> {
  return waitFor(async () => {
    await vi.dynamicImportSettled()
    expect(disk.busy.size).toBe(0)
  })
}
beforeEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  kept.clear()
  localStorage.clear()
  engine.send.mockReset()
  engine.send.mockImplementation(limited)
  engine.release.mockClear()
  engine.steer = vi.fn((_thread: Thread, _text: string) => Promise.resolve(false))
  engine.models = listedNone
  Object.assign(refusing, { delete: false, write: false, after: null })
  Object.assign(slow, { write: null, read: null, list: null })
  Object.assign(disk, { busy: new Set(), held: new Set() })
  Object.assign(gathering, { gate: Promise.resolve(), asked: 0 })
  Object.assign(ticking, { answer: null, asked: [] })
  place.activeSpaceId = 'work'
  marks.asks = []
  place.noteFrom.mockClear()
  for (const list of [deleted, stoppedCalls, goneCalls, edits]) list.length = 0
})
afterEach(() => waitFor(() => expect(disk.busy.size).toBe(0)))
const around = { front: null, selection: '' }
const none = { ...around, picked: null }
const provider = { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' } as const
const CLOCK = ['setTimeout', 'clearTimeout', 'Date'] as const
const you = (text: string, id: string = crypto.randomUUID()): Turn => ({
  id,
  role: 'you',
  at: 1,
  parts: [],
  draft: { text, attachments: [] },
})
const model = (text = '', id: string = crypto.randomUUID()): Turn => ({
  id,
  role: 'model',
  at: 2,
  parts: text ? [{ kind: 'text', text }] : [],
})
function later<T = void>() {
  let go!: (value: T) => void
  let refuse!: (error: Error) => void
  const over = new Promise<T>((resolve, reject) => {
    go = resolve
    refuse = reject
  })
  return { over, go, refuse }
}
function slowly(what: keyof typeof slow) {
  const { over, go } = later()
  slow[what] = over
  return () => {
    slow[what] = null
    go()
  }
}
function gathers() {
  const { over, go } = later()
  gathering.gate = over
  onTestFinished(() => go())
  return go
}
async function given(turns: Turn[], more: Partial<Thread> = {}): Promise<Thread> {
  const { keepThread, newThread } = await import('../chat/threads')
  const thread = Object.assign(newThread('work', 'p', 'm'), { turns }, more)
  await keepThread(thread)
  return thread
}
const had = (space: string, title: string, updated: number, more: Partial<Thread> = {}) =>
  given([{ id: `${title}-1`, role: 'you', at: updated, parts: [] }], { space, title, updated, ...more })
async function asked(more: Turn[] = [], spaces = ['work', 'home']) {
  const thread = await given([you('old question', 'u1'), ...more], { title: 'Plan' })
  const chat = await opened(spaces)
  await chat.openThread(thread.id, false)
  return { chat, id: thread.id, thread: chat.thread! }
}
const bodyOf = (id: string) => kept.get('work')?.get(id)?.body ?? ''
const onDisk = (id: string) => (bodyOf(id) ? (JSON.parse(bodyOf(id)) as Thread) : null)
function changedByB(id: string, change: (thread: Thread) => void): void {
  const thread = onDisk(id)!
  change(thread)
  kept.get('work')?.set(id, { head: kept.get('work')?.get(id)?.head, body: JSON.stringify(thread) })
}
const wordsOfB = { ...you('from B', 'b1'), at: 9 }
function answerTurns(thread: Thread, draft: Draft, on: Hear) {
  const both = [{ ...you(''), draft }, model()]
  thread.turns.push(...both)
  for (const turn of both) on({ type: 'turn', turn })
}
function answers(text: string, stop: 'end' | 'stopped' = 'end') {
  engine.send.mockImplementation((thread, draft, on) => {
    answerTurns(thread, draft, on)
    thread.turns.at(-1)?.parts.push({ kind: 'text', text })
    on({ type: 'done', stop })
    return Promise.resolve()
  })
}
function holds(stopped: EngineEvent = { type: 'done', stop: 'stopped' }) {
  const { over, go, refuse } = later()
  const held = {
    signals: [] as AbortSignal[],
    thread: null as unknown as Thread,
    refuse,
    hear: (_: EngineEvent): void => undefined,
    put: (turn: Turn) => {
      held.thread.turns.push(turn)
      held.hear({ type: 'turn', turn })
    },
    tell: (part: Part, index = 0) => {
      const turn = held.thread.turns.at(-1)!
      turn.parts[index] = part
      held.hear({ type: 'part', turn: turn.id, index, part })
    },
    end: (event: EngineEvent = { type: 'done', stop: 'end' }) => {
      held.hear(event)
      go()
    },
  }
  engine.send.mockImplementationOnce((thread, draft, on, signal) => {
    Object.assign(held, { thread, hear: on })
    answerTurns(thread, draft, on)
    if (signal) held.signals.push(signal)
    if (signal?.aborted) held.end(stopped)
    signal?.addEventListener('abort', () => held.end(stopped))
    return over
  })
  return held
}
function steers(into: { put: (turn: Turn) => void }) {
  engine.steer = vi.fn((_thread: Thread, text: string) => {
    into.put({ ...you(text), steered: true })
    into.put(model())
    return Promise.resolve(true)
  })
}
const fails = () => engine.send.mockImplementationOnce(() => Promise.reject(new Error('down')))
function say(chat: Panel, text: string, chips: Panel['chips'] = []): void {
  chat.text = text
  chat.chips = chips
  chat.submit(around)
}
const sent = () => engine.send.mock.calls.map(([, draft]) => draft.text)
const sends = (...words: string[]) => waitFor(() => expect(sent()).toEqual(words))
const rests = (chat: Panel) => waitFor(() => expect(chat.running).toEqual([]))
const queue = (chat: Panel) => chat.queue.map((one) => one.text)
const titles = (chat: Panel) => chat.heads.map((one) => one.title)
const listed = (chat: Panel) => chat.heads.map((one) => one.id)
const says = (thread: Thread | null | undefined) => JSON.stringify(thread?.turns ?? [])
const words = (thread: Thread | null) =>
  (thread?.turns ?? []).filter((one) => one.role === 'you').map((one) => one.draft?.text)
async function behind(chat: Panel, ...more: string[]) {
  const held = holds()
  say(chat, 'first')
  await sends('first')
  for (const text of ['second', ...more]) say(chat, text)
  return held
}
async function takenElsewhere(id: string) {
  const { turns } = await import('../chat/turns.svelte')
  turns.step(id, { type: 'taken' })
}
function withLocks(locks: object): void {
  const was = Object.getOwnPropertyDescriptor(navigator, 'locks')
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks })
  onTestFinished(() => {
    if (was) Object.defineProperty(navigator, 'locks', was)
    else Reflect.deleteProperty(navigator, 'locks')
  })
}
async function lockedByB(name: string): Promise<() => void> {
  const { over, go } = later()
  onTestFinished(() => go())
  await new Promise<void>((held) => {
    navigator.locks
      .request(name, () => {
        held()
        return over
      })
      .catch(() => undefined)
  })
  return go
}
const tasksHere = async () => (await import('../commands/tasks.svelte')).tasks
async function works(id: string) {
  const tasks = await tasksHere()
  const stopped: string[] = []
  for (const kind of ['loop', 'goal', 'fork'] as const) {
    tasks.add({ thread: id, kind, label: kind, stop: () => void stopped.push(kind) })
  }
  return () => waitFor(() => expect(stopped.sort()).toEqual(['fork', 'goal', 'loop']))
}
type Chat = Awaited<ReturnType<typeof opened>>
function asksOfAgents(chat: Chat, ...threads: string[]) {
  marks.asks = threads.map((thread) => ({ id: `q-${thread}`, thread, summary: '' }))
  chat.asked(marks.asks)
}
const callOf = (id: string, state: 'running' | 'ok'): Part => ({
  kind: 'tool',
  id,
  verb: 'edit_note',
  args: {},
  state,
})
describe('the panel’s chats', () => {
  test('move a chat open on an account the vault moved to a fresh id along with it', async () => {
    const plan = await had('work', 'Quarterly plan', 1_000)
    const chat = await opened()
    await chat.openThread(plan.id, false)
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    chat.known.by = { p: [] }
    const { keepMoves } = await import('../../../ai-providers/src/api')
    keepMoves({ p: 'p-2' })
    expect([chat.thread?.provider, chat.head?.provider, chat.heads[0]?.provider]).toEqual(['p-2', 'p-2', 'p-2'])
    expect(chat.models).toEqual({ 'p-2': [] })
  })
  test('drop a model list asked before the vault moved its account off that id', async () => {
    const chat = await launched()
    chat.know(['work'])
    const list = later<unknown[]>()
    const models = vi.fn(() => list.over)
    engine.models = models
    const listing = chat.loadModels(provider)
    await waitFor(() => expect(models).toHaveBeenCalled())
    const { keepMoves } = await import('../../../ai-providers/src/api')
    keepMoves({ p: 'p-3' })
    list.go([{ id: 'theirs', name: 'Theirs' }])
    await listing
    expect(chat.models.p).toBeUndefined()
  })
  test('let go of a chat read once another is open, so a long session holds only what it shows', async () => {
    const made: string[] = []
    for (let at = 0; at < 12; at++) made.push((await had('work', `Chat ${at}`, 1_000 + at)).id)
    const chat = await opened()
    for (const id of made) await chat.openThread(id, false)
    const readsOf = (id: string) => readIds.filter((one) => one === id).length
    const reopened = async (id: string) => {
      const was = readsOf(id)
      await chat.openThread(id, false)
      return readsOf(id) > was
    }
    const [last, ...others] = made.reverse()
    expect(await reopened(last!)).toBe(false)
    for (const id of others) expect(await reopened(id)).toBe(true)
    expect(await reopened(last!)).toBe(true)
    await chat.openThread(others.at(-1)!, false)
    expect(chat.thread?.title).toBe('Chat 0')
  })
  test('show the one picked last, however long an earlier one takes to read', async () => {
    const [plan, garden] = [await had('work', 'Quarterly plan', 5_000), await had('work', 'Garden', 4_000)]
    const chat = await opened()
    chat.newThread()
    const read = slowly('read')
    const first = chat.openThread(plan.id, false)
    slow.read = null
    await chat.openThread(garden.id, false)
    read()
    await first
    expect(chat.thread?.id).toBe(garden.id)
    const again = chat.openThread(plan.id, false)
    chat.send('Water them')
    await again
    expect(chat.thread?.id).toBe(garden.id)
  })
  test('tell whoever draws them the folder of the space the chat asks about', async () => {
    const plan = await had('work', 'Quarterly plan', 5_000)
    const chat = await opened(['work', 'home'])
    const { computed } = await import('../../../../../test/effects/runes.svelte')
    const root = computed(() => chat.root)
    expect(root()).toBe('/notes/Work')
    chat.here('home')
    expect(root()).toBe('/notes/Home')
    await chat.openThread(plan.id, false)
    expect(root()).toBe('/notes/Work')
  })
  test('start a new one on the model last picked, the next time too', async () => {
    await (await opened()).chooseModel('p', 'picked')
    expect((await opened()).head?.model).toBe('picked')
  })
  test('delete a thread from the space it is kept in', async () => {
    const garden = await had('home', 'Garden', 1_000)
    const chat = await opened(['work', 'home', 'more'])
    await waitFor(() => expect(listed(chat)).toEqual([garden.id]))
    await chat.remove(garden.id)
    expect(deleted).toEqual([`home/${garden.id}`])
    expect(listed(chat)).toEqual([])
  })
  test('take a task done with AI as one more, sent in its mode while the open one stays', async () => {
    const chat = await opened(['work', 'home'])
    const open = chat.thread
    void chat.startAside('home', 'Book the dentist', 'auto', 'Do this task')
    const task = chat.threadOf(chat.running[0] ?? '')
    expect([task?.space, task?.title, task?.mode]).toEqual(['home', 'Book the dentist', 'auto'])
    expect(chat.pending[task?.id ?? '']?.text).toBe('Do this task')
    expect(chat.thread).toBe(open)
    await waitFor(() => expect(titles(chat)).toEqual(['Book the dentist']))
  })
  test('say which space a running thread works in, for its calls that name none', async () => {
    const chat = await opened(['work', 'home'])
    const { callerOf, threadSpaceOf } = await import('../../../automation/src/api')
    const aside = chat.startAside('home', 'Book the dentist', 'auto', 'Do this task')
    const agent = { id: 'orden-anthropic', name: 'Claude', built_in: true }
    const spaces = [chat.running[0], 'nobody', undefined].map((task) => threadSpaceOf(callerOf(agent, task)))
    expect(spaces).toEqual(['home', null, null])
    await aside
  })
  test('send it once at the reset, though the machine slept until after it or the reset is a month away', async () => {
    const chat = await opened()
    say(chat, 'go on')
    await waitFor(() => expect(chat.resets[chat.thread!.id]).toEqual({ until, waiting: false }))
    vi.useFakeTimers({ now: until - 30 * 86_400_000, toFake: [...CLOCK] })
    chat.waitForReset(true)
    await elapse(3_600_000)
    expect(sent()).toEqual(['go on'])
    vi.setSystemTime(until + 3_600_000)
    await elapse(60_000)
    vi.useRealTimers()
    await sends('go on', 'go on')
  })
  test('waits on for the plan to reset while another window writes in the chat for a moment', async () => {
    const chat = await opened()
    say(chat, 'go on')
    const { id } = chat.thread!
    await waitFor(() => expect(chat.resets[id]?.waiting).toBe(false))
    chat.waitForReset(true)
    await settled()
    const free = await lockedByB(`orden-ai-answer:${id}`)
    await chat.saw(id)
    const during = chat.resets[id]?.waiting
    free()
    await waitFor(() => expect(onDisk(id)?.seen).toBe(chat.thread?.seen))
    expect([during, chat.resets[id]?.waiting]).toEqual([true, true])
  })
  test('wait no longer for the plan to reset once the wait is taken back', async () => {
    const chat = await opened()
    say(chat, 'go on')
    await waitFor(() => expect(chat.resets[chat.thread!.id]?.waiting).toBe(false))
    vi.useFakeTimers({ now: until - 3_600_000, toFake: [...CLOCK] })
    chat.waitForReset(true)
    chat.waitForReset(false)
    await vi.advanceTimersByTimeAsync(7_200_000)
    vi.useRealTimers()
    expect(sent()).toEqual(['go on'])
  })
})
describe('the field while a message is changed', () => {
  const note = { kind: 'note', path: '/notes/Work/Plan.md', name: 'Plan' } as never
  test('leaves the draft alone while an earlier message is edited in place, and on Escape', async () => {
    const { chat, id } = await asked()
    chat.text = 'a long new draft'
    chat.chips = [note]
    chat.startEdit('u1')
    expect([chat.editing?.id, chat.text, chat.chips]).toEqual(['u1', 'a long new draft', [note]])
    chat.saidEdit.end(id)
    expect([chat.editing, chat.text, chat.chips]).toEqual([null, 'a long new draft', [note]])
  })
  test('sends nothing for a message edited in place down to nothing', async () => {
    const { chat } = await asked()
    chat.startEdit('u1')
    chat.resend('   ')
    expect([chat.editing?.id, edits]).toEqual(['u1', []])
  })
  test('takes a queued message changed down to nothing out of the queue', async () => {
    const { chat } = await asked()
    await behind(chat, 'third', 'fourth')
    const { id } = chat.queue[1]!
    chat.holdQueued(id)
    chat.changeQueued(id, '   ')
    expect(chat.holding).toBeNull()
    expect(queue(chat)).toEqual(['second', 'fourth'])
  })
  test('holds one queued message at a time, and none that is not queued', async () => {
    const { chat } = await asked()
    await behind(chat, 'third')
    const [second, third] = chat.queue
    chat.holdQueued(second!.id)
    chat.holdQueued(third!.id)
    expect(chat.holding?.id).toBe(third!.id)
    chat.letQueuedGo()
    chat.holdQueued('gone')
    expect(chat.holding).toBeNull()
    expect(queue(chat)).toEqual(['second', 'third'])
  })
  test('keeps a queued message that could not be sent, whatever the field holds by then', async () => {
    const { chat } = await asked()
    const first = holds()
    fails()
    say(chat, 'first')
    await sends('first')
    const herons = { kind: 'words', id: 'w', label: 'w', text: 'Herons stand' } as const
    say(chat, 'second', [herons])
    chat.text = 'typed since'
    first.end()
    await waitFor(() => expect(chat.trouble).toBe('down'))
    expect([chat.text, chat.chips]).toEqual(['second\n\ntyped since', [herons]])
  })
  test('keeps a message that could not be sent in the queue of its chat, once another chat is in front', async () => {
    const { chat, id } = await asked()
    const { over, refuse } = later()
    engine.send.mockImplementationOnce(() => over)
    say(chat, 'and egrets?')
    await sends('and egrets?')
    chat.newThread()
    refuse(new Error('down'))
    await rests(chat)
    await settled()
    expect([chat.text, chat.trouble]).toEqual(['', null])
    await chat.openThread(id, false)
    expect(queue(chat)).toEqual(['and egrets?'])
    expect(sent()).toEqual(['and egrets?'])
  })
  test('keeps what is being changed with its chat while another one is in front, and sends none of it (lxorb/orden-issues#2854)', async () => {
    const { chat, id } = await asked()
    const first = await behind(chat)
    const second = chat.queue[0]!.id
    chat.holdQueued(second)
    chat.holdQueued(second, 'second, chan')
    first.end()
    await rests(chat)
    chat.startEdit('u1')
    chat.saidEdit.type(id, 'old question, chan')
    chat.newThread()
    expect([chat.editing, chat.holding]).toEqual([null, null])
    await settled()
    expect(sent()).toEqual(['first'])
    await chat.openThread(id)
    expect(chat.editing).toEqual({ id: 'u1', text: 'old question, chan' })
    expect(chat.holding).toEqual({ id: second, text: 'second, chan' })
    chat.changeQueued(second, 'second, changed')
    await sends('first', 'second, changed')
  })
  test('lets a held queued message go when it is steered into the running answer', async () => {
    const { chat } = await asked()
    const first = await behind(chat)
    steers(first)
    const { id } = chat.queue[0]!
    chat.holdQueued(id)
    chat.steerQueued(id)
    expect(chat.holding).toBeNull()
    first.end()
    await rests(chat)
    expect(engine.steer).toHaveBeenCalledWith(expect.anything(), 'second')
    expect(sent()).toEqual(['first'])
  })
  test('keeps a queued message whole when its note cannot go into the running answer', async () => {
    const { chat } = await asked()
    await behind(chat)
    say(chat, 'with a note', [{ kind: 'words', id: 'Herons', label: 'Herons', text: 'Herons fish.' }])
    chat.steerQueued(chat.queue[1]!.id)
    expect(chat.queue[1]).toMatchObject({ text: 'with a note', chips: [{ id: 'Herons' }] })
    expect(engine.steer).not.toHaveBeenCalled()
  })
  test('lists a chat by the name typed while its answer ended behind another chat', async () => {
    const { chat, id } = await asked()
    const first = await behind(chat)
    chat.unqueue(chat.queue[0]!.id)
    const name = later<string>()
    asksName.mockReturnValueOnce(name.over)
    const renamed = chat.rename(undefined, id)
    chat.newThread()
    first.end()
    await waitFor(() => expect(chat.threadOf(id)).toBeNull())
    name.go('Herons')
    await renamed
    expect(titles(chat)).toEqual(['Herons'])
  })
  test('a chat rewound to before its first message is kept as that, and is no new chat', async () => {
    const { chat, id, thread } = await asked()
    await chat.alone(thread, () => {
      thread.turns.splice(0)
      return Promise.resolve('end')
    })
    await settled()
    expect(onDisk(id)).toMatchObject({ turns: [] })
    expect(chat.head?.kept).toBe(true)
    chat.newThread()
    expect(chat.thread?.id).not.toBe(id)
  })
  test('a message sent while the chat is rewound is asked after it, and the field of another chat is left alone', async () => {
    const { chat, thread } = await asked()
    const { over, go } = later()
    const rewinding = chat.alone(thread, async () => {
      await over
      thread.turns.splice(0)
      chat.fill(thread, 'first')
      return 'end'
    })
    say(chat, 'second')
    await settled()
    expect(sent()).toEqual([])
    expect(await chat.alone(thread, () => Promise.resolve('end'))).toBeUndefined()
    chat.newThread()
    chat.text = 'elsewhere'
    go()
    await rewinding
    await sends('second')
    expect(chat.text).toBe('elsewhere')
  })
  test('Stop ends a compaction at once, whatever its engine does, and says so (lxorb/orden-issues#2031)', async () => {
    const { chat, thread } = await asked()
    const compact = vi.spyOn(engine, 'compact').mockReturnValue(later<object>().over)
    chat.compact()
    await waitFor(() => expect(compact).toHaveBeenCalled())
    expect([chat.busy, chat.head?.answer]).toEqual([true, null])
    chat.stop()
    await rests(chat)
    expect(compact.mock.calls[0]?.[2].aborted).toBe(true)
    expect(chat.trouble).toBeNull()
    expect(thread.turns).toHaveLength(2)
    expect(thread.turns[1]?.parts).toEqual([{ kind: 'notice', code: 'stopped', text: '' }])
  })
  test('says a compaction failed only in the thread it failed in', async () => {
    const { chat } = await asked()
    const { over, refuse } = later<object>()
    const compact = vi.spyOn(engine, 'compact').mockReturnValue(over)
    chat.compact()
    await waitFor(() => expect(compact).toHaveBeenCalled())
    chat.newThread()
    refuse(new Error('too long'))
    await rests(chat)
    await settled()
    expect(chat.trouble).toBeNull()
    chat.ensure()
    chat.compact()
    expect(chat.trouble).toBe('Nothing to compact')
  })
  test('a failed compaction says why, keeps the model, and the next one starts without its trouble (lxorb/orden-issues#3147)', async () => {
    const { chat, thread } = await asked()
    Object.assign(thread, { usage: { ...thread.usage, input: 150_000 }, autocompact: 100_000 })
    const compact = vi.spyOn(engine, 'compact').mockRejectedValueOnce(new Error('too long'))
    ticking.answer = { id: 'switch', ticked: false }
    expect(await chat.chooseModel('p', 'other')).toBe(false)
    expect([thread.model, chat.trouble]).toEqual(['m', 'too long'])
    compact.mockResolvedValueOnce({ kind: 'summary', model: 'm', summary: 'Herons wait.' })
    chat.compact()
    await rests(chat)
    expect(compactionIn(thread.turns)?.summary).toBe('Herons wait.')
    expect(chat.trouble).toBeNull()
  })
  test('keeps a held queued message unsent in its place when a rewind takes the field', async () => {
    const { chat, thread } = await asked()
    const first = await behind(chat)
    chat.text = 'my draft'
    chat.holdQueued(chat.queue[0]!.id)
    first.end()
    await rests(chat)
    chat.fill(thread, 'first')
    expect([chat.holding, chat.text]).toEqual([null, 'first\n\nmy draft'])
    expect(queue(chat)).toEqual(['second'])
    await settled()
    expect(sent()).toEqual(['first'])
  })
  test.each([
    ['archived', async (chat: Panel) => void chat.archive()],
    ['given to a rewind', async (chat: Panel) => chat.fill(chat.thread!, '')],
    [
      'left where its provider is gone',
      async (chat: Panel) => {
        const { ai } = await import('../../../ai-providers/src/store.svelte')
        vi.spyOn(ai, 'provider').mockReturnValue(null)
        chat.newThread()
      },
    ],
  ])('keeps a held queued message unsent once the chat is %s while its answer is still written', async (_, act) => {
    const { chat, id } = await asked()
    const first = await behind(chat)
    chat.holdQueued(chat.queue[0]!.id)
    const write = slowly('write')
    first.end()
    await waitFor(() => expect([chat.busy, disk.held.size]).toEqual([false, 1]))
    await act(chat)
    write()
    await settled()
    expect(sent()).toEqual(['first'])
    const { turns } = await import('../chat/turns.svelte')
    expect(turns.queued[id]?.map((one) => one.text)).toEqual(['second'])
  })
})
describe('a note made of a thread', () => {
  async function openIn(space: string, front: string) {
    const thread = await had(space, 'Plan', 1_000)
    const chat = await opened(['work', 'home'], space)
    await chat.openThread(thread.id, false)
    chat.here(front)
    place.activeSpaceId = front
    return chat
  }
  const notice = (chat: Panel, text: string) =>
    waitFor(() => expect(chat.thread?.turns.at(-1)?.parts).toMatchObject([{ kind: 'notice', text }]))
  test('is written in the thread’s own space, not the one in front', async () => {
    const chat = await openIn('work', 'home')
    await chat.exportThread()
    expect(place.noteFrom.mock.calls.map((call) => call[1])).toEqual(['/notes/Work'])
  })
  test('is refused, and says so, where the thread’s space may only be read', async () => {
    const chat = await openIn('work', 'home')
    place.noteFrom.mockResolvedValueOnce(null)
    await chat.noteFrom('# Answer\n')
    expect(place.noteFrom).toHaveBeenCalledTimes(1)
    await notice(chat, 'Save as a note: you can only read this space')
  })
  test('is refused, and says so, where the thread’s space is not on this device', async () => {
    const chat = await openIn('work', 'home')
    chat.thread!.space = 'gone'
    await chat.noteFrom('# Answer\n')
    expect(place.noteFrom).not.toHaveBeenCalled()
    await notice(chat, 'Save as a note: no such space')
  })
})
describe('a chat while it answers', () => {
  test('signing out ends the answers under way and the loops of any chat', async () => {
    const { chat, id } = await asked()
    holds()
    chat.send('go on')
    await sends('go on')
    const { account } = await import('../../../accounts/src/api')
    const over = [await works(id), await works('a chat never asked here')]
    chat.newThread()
    await account.signOut()
    await rests(chat)
    for (const stopped of over) await stopped()
  })
  test('stays deleted once deleted in another window while it answers here', async () => {
    const { chat, id } = await asked()
    holds()
    chat.send('go on')
    await sends('go on')
    kept.get('work')?.delete(id)
    fromWindowB('thread-deleted', { id, space: 'work' })
    await settled()
    expect(bodyOf(id)).toBe('')
    expect(listed(chat)).not.toContain(id)
    expect(chat.thread?.id).not.toBe(id)
  })
  test('a branch the disk will not keep still opens, and its refusal is handled', async () => {
    const { chat, id } = await asked()
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    onTestFinished(() => {
      process.off('unhandledRejection', unhandled)
      refusing.write = false
    })
    refusing.write = true
    await chat.branch()
    await settled()
    expect(chat.thread?.id).not.toBe(id)
    expect(unhandled).not.toHaveBeenCalled()
  })
  test('Ask again asks nothing where another window asked something since', async () => {
    const { chat, id } = await asked()
    await settled()
    changedByB(id, ({ turns }) => turns.push(wordsOfB))
    chat.retry()
    await rests(chat)
    await settled()
    expect(sent()).toEqual([])
    expect(onDisk(id)?.turns.map((one) => one.id)).toEqual(['u1', 'b1'])
  })
  test('Ask again sends the message at its first time, so what the first try changed is its own', async () => {
    const { chat, thread } = await asked([model('', 'm1')])
    engine.send.mockImplementationOnce((into, draft, on) => {
      const turn = { ...you('', 'u2'), at: 5_000, draft }
      into.turns.push(turn)
      on({ type: 'turn', turn })
      on({ type: 'done', stop: 'end' })
      return Promise.resolve()
    })
    chat.retry()
    await waitFor(() => expect(thread.turns).toMatchObject([{ id: 'u2', at: 1 }]))
  })
  test.each(['refused', 'stopped'])(
    'Ask again leaves the message and its answer in the file until the message is asked, and in the chat when it is %s before',
    async (how) => {
      const compaction = { upTo: 'u1', kind: 'summary', model: 'm', summary: 'so far' } as const
      const { chat, id, thread } = await asked([{ ...model('', 'm1'), parts: [{ ...COMPACTED, compaction }] }])
      const { keepThread } = await import('../chat/threads')
      const { over, go, refuse } = later()
      engine.send.mockImplementationOnce((_thread, _draft, _on, signal) => {
        signal?.addEventListener('abort', () => go())
        return over
      })
      await settled()
      chat.retry()
      await waitFor(() => expect(engine.send).toHaveBeenCalled())
      expect(thread.turns).toEqual([])
      await keepThread(thread)
      expect(onDisk(id)?.turns.map((one) => one.id)).toEqual(['u1', 'm1'])
      if (how === 'refused') refuse(new Error('down'))
      else chat.stop()
      await rests(chat)
      expect(chat.trouble).toBe(how === 'refused' ? 'down' : null)
      expect(compactionIn(thread.turns)).toEqual(compaction)
      for (const one of [thread, onDisk(id)]) expect(one?.turns.map((turn) => turn.id)).toEqual(['u1', 'm1'])
    },
  )
  test('an engine that could not be stopped leaves the chat failed, not stopped (lxorb/orden-issues#2978)', async () => {
    const { chat, thread } = await asked()
    holds({ type: 'done', stop: 'error', error: 'Codex failed' })
    chat.send('first')
    await sends('first')
    chat.stop()
    await rests(chat)
    expect(thread.state).toBe('error')
  })
  test('words written after Stop go once the stopped answer has ended, after those from before it', async () => {
    const { chat } = await asked()
    holds()
    chat.send('first')
    await sends('first')
    chat.send('before')
    chat.stop()
    chat.send('after')
    await sends('first', 'before', 'after')
  })
  test('Stop waits for nothing that is gathered, and the message waits in the queue with all it carries', async () => {
    const { chat, thread } = await asked()
    await settled()
    const go = gathers()
    const chip = { kind: 'words' as const, id: 'my file', label: 'my file', text: 'Herons wade.' }
    const beside = { front: null, selection: 'the shore' }
    chat.text = 'my new question'
    chat.chips = [chip]
    chat.submit(beside)
    await waitFor(() => expect(gathering.asked).toBe(1))
    chat.stop()
    await rests(chat)
    expect(chat.queue).toMatchObject([{ text: 'my new question', chips: [chip], around: beside }])
    go()
    await settled()
    expect(sent()).toEqual([])
    expect(words(thread)).toEqual(['old question'])
    chat.steerQueued(chat.queue[0]!.id)
    await waitFor(() => expect(engine.send).toHaveBeenCalledTimes(1))
    expect(engine.send.mock.calls[0]?.[1].attachments).toContainEqual({ label: 'my file', text: 'Herons wade.' })
  })
  test('starts a new chat while the first message of the open one is gathered', async () => {
    const chat = await opened()
    chat.newThread()
    const first = chat.thread!.id
    const go = gathers()
    say(chat, 'the first question')
    expect(chat.busy).toBe(true)
    chat.newThread()
    expect(chat.thread?.id).not.toBe(first)
    go()
    await settled()
    expect(words(chat.thread)).toEqual([])
  })
  test('follows the reader again once a first message refused before any turn is back', async () => {
    const chat = await opened(['work', 'home'])
    await settled()
    const go = gathers()
    fails()
    say(chat, 'first')
    chat.here('home')
    go()
    await waitFor(() => expect(chat.trouble).toBe('down'))
    await settled()
    expect(chat.thread).toMatchObject({ turns: [], space: 'home' })
  })
  test('sends next only the steered words the answer never took, once', async () => {
    const { chat, thread } = await asked()
    await settled()
    const go = gathers()
    const first = holds()
    say(chat, 'first')
    chat.text = 'A'
    chat.steer()
    await settled()
    go()
    await sends('first')
    steers(first)
    chat.text = 'B'
    chat.steer()
    await settled()
    first.end()
    await sends('first', 'A')
    await settled()
    expect(sent()).toEqual(['first', 'A'])
    expect(words(thread).filter((one) => one === 'B')).toHaveLength(1)
  })
  test('keeps the provider picked for a fresh chat whose first message is refused', async () => {
    const chat = await opened()
    await settled()
    await chat.chooseModel('other', 'm2')
    fails()
    say(chat, 'first')
    await waitFor(() => expect(chat.trouble).toBe('down'))
    await settled()
    expect(chat.thread).toMatchObject({ provider: 'other', model: 'm2' })
  })
  test('goes on with what it began with when another model, effort and speed are chosen, and the next one has them (lxorb/orden-issues#2845)', async () => {
    const { chat, thread } = await asked()
    const { ai } = await import('../../../ai-providers/src/store.svelte')
    vi.spyOn(ai, 'provider').mockImplementation((id) => ({ ...provider, id }))
    const efforts = ['auto', 'high']
    chat.known.by = {
      p: [{ id: 'm', name: 'M', efforts, window: 200_000 } as never],
      q: [{ id: 'theirs', name: 'Theirs', efforts, fast: true, window: 32_000 } as never],
    }
    const used = { input: 700, cached: 0, output: 1, reasoning: 0, window: 200_000 }
    const runsWith = () => [thread.provider, thread.model, thread.effort, !!thread.fast]
    holds()
    say(chat, 'second')
    await waitFor(() => expect(words(thread).at(-1)).toBe('second'))
    const began = runsWith()
    thread.usage = used
    await chat.chooseModel('q', 'theirs')
    chat.setEffort('high')
    chat.setFast(true)
    chat.setMode('auto')
    const chosen = { provider: 'q', model: 'theirs', effort: 'high', fast: true }
    expect(runsWith()).toEqual(began)
    expect(chat.head).toMatchObject({ ...chosen, mode: 'auto', usage: used })
    expect(thread.mode).toBe('auto')
    expect(engine.release).not.toHaveBeenCalled()
    await waitFor(() => expect(onDisk(thread.id)).toMatchObject(chosen))
    chat.stop()
    await rests(chat)
    expect(runsWith()).toEqual(Object.values(chosen))
    expect(chat.head?.usage).toMatchObject({ input: 0, window: 32_000 })
    await waitFor(() => expect(engine.release).toHaveBeenCalledTimes(1))
    chat.known.by = { q: [{ id: 'unmeasured', name: 'Unmeasured', efforts, window: null } as never] }
    await chat.chooseModel('q', 'unmeasured')
    expect(thread.usage.window).toBeNull()
  })
  test('keeps the message of a chat whose delete was refused while it was gathered', async () => {
    const { chat, id } = await asked()
    await settled()
    const go = gathers()
    holds()
    const { over, go: refuse } = later()
    Object.assign(refusing, { delete: true, after: over })
    say(chat, 'my new question')
    await waitFor(() => expect(gathering.asked).toBe(1))
    const removing = chat.remove(id)
    await settled()
    go()
    await settled()
    refuse()
    await removing
    await rests(chat)
    await settled()
    expect(listed(chat)).toContain(id)
    expect(queue(chat)).toEqual(['my new question'])
  })
})
describe('a chat’s unread mark (#1064)', () => {
  test('comes with an answer, goes once seen, and both outlast a restart', async () => {
    answers('Far.')
    const chat = await opened()
    say(chat, 'how far is the moon')
    const { id } = chat.thread!
    await waitFor(() => expect(chat.unread.has(id)).toBe(true))
    const again = await opened()
    await waitFor(() => expect(again.unread.has(id)).toBe(true))
    await again.saw(id)
    expect(again.unread.has(id)).toBe(false)
    const third = await launched()
    third.know(['work'])
    await waitFor(() => expect(third.every.map((one) => one.id)).toContain(id))
    expect(third.unread.has(id)).toBe(false)
  })
  test('comes with a question for the reader, before the answer is over', async () => {
    const held = holds()
    const chat = await opened()
    say(chat, 'tidy Birds')
    const { id } = chat.thread!
    await sends('tidy Birds')
    held.tell(callOf('c1', 'running'))
    expect(chat.unread.has(id)).toBe(false)
    asksOfAgents(chat, id)
    await waitFor(() => expect(chat.unread.has(id)).toBe(true))
    expect(chat.running).toContain(id)
  })
  test('a helper’s answer is its chat’s, and a command’s line is one too', async () => {
    const parent = await had('work', 'Serie 6', 3_000)
    const helper = await had('work', '↳ Aufgabe 5', 4_000, { parent: parent.id })
    const chat = await opened()
    await waitFor(() => expect(chat.every).toHaveLength(2))
    expect(chat.unread.size).toBe(0)
    await chat.openThread(helper.id, false)
    chat.line(chat.thread!, '↳ done')
    expect([...chat.unread]).toEqual([parent.id])
    await chat.saw(parent.id)
    expect(chat.unread.size).toBe(0)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1)
    chat.line(chat.threadOf(parent.id)!, '↳ done')
    expect([...chat.unread]).toEqual([parent.id])
  })
})
describe('an answer on its way', () => {
  async function answering() {
    const held = holds()
    const chat = await opened()
    chat.send('Tidy the herons')
    const { id } = chat.thread!
    await sends('Tidy the herons')
    await waitFor(() => expect(onDisk(id)?.answering).toBeTruthy())
    await waitFor(() => expect(chat.head?.answer).toBe(onDisk(id)?.answering))
    const written = () => onDisk(id) as Thread & { answeringAt: number }
    return { held, id, written, thread: held.thread }
  }
  test('takes what another window changed about it, writes it down and says so', async () => {
    const { id, written } = await answering()
    fromWindowB('thread-fields', { id: 'asked', what: { id, fields: { title: 'Herons', pinned: 7 } } })
    await waitFor(() => expect(toldOthers('answered')).toMatchObject([{ id: 'asked', done: true }]))
    expect(written()).toMatchObject({ title: 'Herons', pinned: 7 })
  })
  test('has what a finished call changed written at once', async () => {
    const { held, written } = await answering()
    const part = { ...callOf('c', 'ok'), change: { path: 'Birds.md', added: 2, removed: 1 } } as Part
    held.tell(part)
    await waitFor(() => expect(written().turns[1]?.parts[0]).toEqual(part))
  })
  test('is read back with every word shown, though the disk took none since it began', async () => {
    const { held, id, thread, written } = await answering()
    const { settleUp } = await import('../../../parting/src/api')
    refusing.write = true
    held.tell({ kind: 'text', text: 'Herons stand' })
    settleUp()
    await settled()
    expect(written().turns[1]?.parts).toEqual([])
    refusing.write = false
    vi.resetModules()
    const next = await import('../chat/threads')
    const query = vi.spyOn(navigator.locks, 'query').mockResolvedValue({ held: [] })
    const locks = fakeLocks()
    const request = vi
      .spyOn(navigator.locks, 'request')
      .mockImplementation((...given: Parameters<LockManager['request']>) => locks.request(...given))
    expect((await next.readThread('work', id))?.turns[1]?.parts).toEqual([
      { kind: 'text', text: 'Herons stand' },
      { kind: 'notice', code: 'stopped', text: '' },
    ])
    query.mockRestore()
    request.mockRestore()
    held.tell({ kind: 'text', text: 'Herons stand still' })
    settleUp()
    await waitFor(() => expect(written().turns).toEqual(thread.turns))
    await settled()
    expect(Object.keys(localStorage).filter((name) => name.startsWith('orden:') && name.includes(id))).toEqual([])
  })
  test('is written with the thread’s own mode and model, not a one-shot send’s, and a mode chosen meanwhile stays', async () => {
    const chat = await opened()
    const thread = await given([])
    const held = holds()
    chat.adopt(thread, true)
    const ended = chat.turn(thread, 'Review this', { mode: 'auto', model: 'other', effort: 'high' })
    await waitFor(() => expect(onDisk(thread.id)?.turns).toHaveLength(2))
    expect(onDisk(thread.id)).toMatchObject({ mode: 'approve', model: 'm', effort: 'auto' })
    expect(thread).toMatchObject({ mode: 'auto', model: 'other', effort: 'high' })
    chat.setMode('full')
    await waitFor(() => expect(onDisk(thread.id)).toMatchObject({ mode: 'full', model: 'm' }))
    held.end()
    await ended
    expect(thread).toMatchObject({ mode: 'full', model: 'm', effort: 'auto' })
    for (const name of ['own', 'answering']) expect(thread).not.toHaveProperty(name)
  })
  test('is written again while nothing arrives, so another window knows it is alive', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const { written } = await answering()
    const { answeringAt } = written()
    await vi.advanceTimersByTimeAsync(60_000)
    await waitFor(() => expect(written().answeringAt).toBeGreaterThan(answeringAt))
  })
  test('started in two windows at once is answered in one, and the other asks after it', async () => {
    const locks = fakeLocks()
    withLocks(locks)
    const { id } = await given([you('Hi', 'y'), model('Hello', 'm')])
    const windows = [await opened(), await opened()] as const
    for (const chat of windows) await chat.openThread(id, false)
    const [first, second] = [holds(), holds()]
    windows[0].send('From the first window')
    windows[1].send('From the second window')
    await sends('From the first window')
    await waitFor(async () => expect((await locks.query()).pending).toHaveLength(1))
    expect(windows[1].running).toEqual([])
    await windows[1].saw(id)
    const fields = toldOthers('thread-fields').map((one) => Object.keys((one.what as { fields: object }).fields))
    expect(fields).toEqual([['seen']])
    first.end()
    await sends('From the first window', 'From the second window')
    expect(second.thread.turns.slice(0, 4).map((one) => one.id)).toEqual(first.thread.turns.map((one) => one.id))
    second.end()
  })
  test('written in another window draws again only the turns that changed', async () => {
    const chat = await launched()
    chat.here('work')
    const thread = await given([you('Hi'), model('Hello'), you('More'), model('Some')])
    chat.adopt(thread, true)
    const before = chat.turns
    await settled()
    changedByB(thread.id, ({ turns }) => (turns[3]!.parts = [{ kind: 'text', text: 'Some more' }]))
    chat.heardWritten(thread.id)
    await waitFor(() => expect(chat.turns[3]?.parts).toEqual([{ kind: 'text', text: 'Some more' }]))
    expect(chat.turns.slice(0, 3)).toEqual(before.slice(0, 3))
    for (const at of [0, 1, 2]) expect(chat.turns[at]).toBe(before[at])
  })
})
describe('where a chat stands', () => {
  test('at work before the first word, in tools, between them and in silence, but not while it asks the reader', async () => {
    const chat = await opened()
    const held = holds()
    chat.send('Hi')
    const { id } = chat.thread!
    expect(chat.working(id)).toBe(true)
    await sends('Hi')
    const text = { kind: 'text', text: 'A short update.' } as const
    const parts = [text, ...(['running', 'ok', 'running'] as const).map((state) => callOf('t', state))]
    expect(parts.map((part) => (held.tell(part), chat.working(id)))).not.toContain(false)
    expect([[id], []].map((asking) => (asksOfAgents(chat, ...asking), chat.working(id)))).toEqual([false, true])
    held.end()
    await waitFor(() => expect(chat.working(id)).toBe(false))
  })
  test('at work while a helper works on what the chat will say, not for a loop between its turns', async () => {
    const { chat, id } = await asked()
    const tasks = await tasksHere()
    const add = (kind: 'research' | 'loop') => tasks.add({ thread: id, kind, label: '', stop: () => undefined })
    add('loop')
    expect([chat.working(id), chat.stoppable, chat.states.get(id)]).toEqual([false, false, 'waiting'])
    const helper = add('research')
    expect([chat.working(id), chat.stoppable]).toEqual([true, true])
    tasks.done(helper.id)
    expect(chat.working(id)).toBe(false)
  })
  test('at work while a command waits for its answer, kept nowhere, also with another chat open meanwhile (lxorb/orden-issues#3503)', async () => {
    const other = await had('work', 'Other', 1)
    const { chat, id, thread } = await asked()
    const { commands } = await (await import('../api')).chatCommands()
    const { over, go } = later<unknown[]>()
    engine.models = () => over
    const before = bodyOf(id)
    const row = commands(chat).find((one) => one.name === 'doctor')!
    const ran = row.run({ args: '', thread, panel: chat })
    expect([chat.working(id), chat.stoppable]).toEqual([true, false])
    await chat.openThread(other.id, false)
    expect([chat.working(id), chat.working(other.id), bodyOf(id)]).toEqual([true, false, before])
    await chat.openThread(id, false)
    go([])
    await ran
    expect([chat.working(id), JSON.stringify(chat.turns.at(-1)?.parts)]).toEqual([
      false,
      expect.stringContaining('Models: ✓ 0'),
    ])
  })
  test('at work while another window answers it, and no longer once that window is gone', async () => {
    const chat = await launched()
    const thread = await given([model('half')])
    vi.useFakeTimers()
    await takenElsewhere(thread.id)
    chat.adopt(thread, true)
    expect(chat.working(thread.id)).toBe(true)
    await vi.advanceTimersByTimeAsync(31_000)
    expect(chat.working(thread.id)).toBe(false)
  })
  test('at work while another window answers what this one answered before, until that window is stuck (lxorb/orden-issues#2074)', async () => {
    answers('Hello.')
    const chat = await opened()
    say(chat, 'hello')
    const { id } = chat.thread!
    await waitFor(() => expect(chat.states.get(id)).toBe('done'))
    await settled()
    await lockedByB(`orden-ai-answer:${id}`)
    vi.useFakeTimers()
    await takenElsewhere(id)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(chat.working(id)).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(chat.working(id)).toBe(false)
  })
  test('done once an answer runs to its end, and written down so', async () => {
    answers('Hello.')
    const chat = await opened()
    say(chat, 'hello')
    await waitFor(() => expect(chat.states.get(chat.thread!.id)).toBe('done'))
    expect(chat.thread?.state).toBe('done')
  })
  test('an error where the answer failed, waiting while it waits on the plan', async () => {
    const chat = await opened()
    say(chat, 'go on')
    const state = () => chat.states.get(chat.thread!.id)
    await waitFor(() => expect(state()).toBe('error'))
    expect(chat.turns.map((one) => one.role)).toEqual(['you', 'model'])
    chat.waitForReset(true)
    expect(state()).toBe('waiting')
    chat.waitForReset(false)
    expect(state()).toBe('error')
  })
  test('pinned to the top, and kept so', async () => {
    const plan = await had('work', 'Plan', 1_000)
    const chat = await opened()
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    await chat.pin(plan.id)
    expect(chat.heads[0]?.pinned).toBeGreaterThan(0)
    const again = await opened()
    await waitFor(() => expect(again.heads[0]?.pinned).toBeGreaterThan(0))
    await again.pin(plan.id, false)
    expect(again.heads[0]?.pinned).toBeUndefined()
  })
  test('waiting on the reader for as long as its question is open, also once the answer is over', async () => {
    const chat = await opened()
    const held = holds()
    say(chat, 'go on')
    await sends('go on')
    const { id } = chat.thread!
    const onDisk = () => (kept.get('work')?.get(id)?.head as { state?: string } | undefined)?.state
    held.tell(callOf('one', 'running'))
    expect(chat.states.get(id)).toBe('running')
    asksOfAgents(chat, id)
    held.tell(callOf('two', 'ok'), 1)
    expect(chat.states.get(id)).toBe('needs-input')
    await waitFor(() => expect(onDisk()).toBe('needs-input'))
    held.end()
    await waitFor(() => expect(onDisk()).toBe('done'))
    expect(chat.states.get(id)).toBe('needs-input')
    asksOfAgents(chat)
    expect(chat.states.get(id)).toBe('done')
  })
  const goal = {
    condition: 'Inbox is empty',
    state: 'pursuing' as const,
    started: 1,
    turns: 2,
    tokens: 3,
    budget: { turns: 30 },
  }
  const working = (more: Partial<Thread>) => given([you('', 'u1')], { title: 'Plan', state: 'running', ...more })
  test('a goal a relaunch found under way is paused, since nothing works toward it', async () => {
    const { id } = await working({ goal })
    const chat = await opened()
    await chat.openThread(id, false)
    expect([chat.thread?.goal?.state, chat.head?.goal?.state]).toEqual(['paused', 'paused'])
  })
  test('a goal another window works toward is under way there, between two answers too, until that window is gone', async () => {
    const { id } = await working({ goal })
    const over = await lockedByB(`orden-ai-goal:${id}`)
    const chat = await opened()
    await chat.openThread(id, false)
    expect(chat.thread?.goal?.state).toBe('pursuing')
    over()
    await waitFor(() => expect(chat.thread?.goal?.state).toBe('paused'))
    const { count } = reads
    chat.heardWritten(id)
    await waitFor(() => expect(reads.count).toBeGreaterThan(count))
    await settled()
    expect(chat.thread?.goal?.state).toBe('paused')
  })
  test('waiting for as long as another window waits in it, opened here or not, and then as its last answer ended (lxorb/orden-issues#3316)', async () => {
    const chats = [await working({ state: 'error' }), await working({ state: 'done' })]
    const names = [...chats.map(({ id }) => `orden-ai-waits:${id}:window-b`), 'orden:window:window-b']
    const over = await Promise.all(names.map(lockedByB))
    const chat = await opened()
    fromWindowB('hello', {})
    await chat.openThread(chats[0]!.id, false)
    const seen = () => chats.map(({ id }) => chat.states.get(id))
    await waitFor(() => expect(seen()).toEqual(['waiting', 'waiting']))
    answers('Hello.')
    say(chat, 'hello')
    await sends('hello')
    await rests(chat)
    expect([chat.states.get(chats[0]!.id), onDisk(chats[0]!.id)?.state]).toEqual(['waiting', 'done'])
    for (const free of over) free()
    await waitFor(() => expect(seen()).toEqual(['done', 'done']))
  })
  test('waiting while this window waits in it, which its lock says and tells the others, and never its file (lxorb/orden-issues#3316)', async () => {
    const { chat, id, thread } = await asked()
    thread.state = 'error'
    const tasks = await tasksHere()
    const isHeld = async () =>
      !!(await navigator.locks.query()).held?.some(({ name }) => name?.includes(`waits:${id}:`))
    const written = () => [onDisk(id)?.state, (kept.get('work')?.get(id)?.head as { state?: string }).state]
    const told = () => toldOthers('thread-written').filter((one) => one.id === id).length
    const before = told()
    const task = tasks.add({ thread: id, kind: 'loop', label: 'again', stop: () => undefined })
    await waitFor(async () => expect(await isHeld()).toBe(true))
    await waitFor(() => expect(told()).toBe(before + 2))
    await waitFor(() => expect(written()).toEqual(['error', 'error']))
    chat.know(['work', 'other'])
    await settled()
    expect(chat.states.get(id)).toBe('waiting')
    tasks.done(task.id)
    await waitFor(() => expect(told()).toBe(before + 4))
    expect([chat.states.get(id), ...written(), await isHeld()]).toEqual(['error', 'error', 'error', false])
  })
  test('words that go only if the file still says so are sent once it says that they went, and not at all where another window was first (lxorb/orden-issues#3330)', async () => {
    const paused = { ...goal, state: 'paused' as const, began: 1 }
    const { chat, id, thread } = await asked()
    await lockedByB(`orden-ai-goal:${id}`)
    changedByB(id, (one) => (one.goal = paused))
    const held = holds()
    const goes = () => thread.goal?.began === 1 && !!Object.assign(thread.goal, { began: 2, state: 'pursuing' })
    const going = chat.turn(thread, 'go on', { goes })
    await sends('go on')
    const written = onDisk(id)?.goal
    held.end()
    await going
    expect(written).toMatchObject({ began: 2, state: 'pursuing' })
    expect((await chat.turn(thread, 'go on', { goes })).stop).toBe('stopped')
    changedByB(id, (one) => (one.goal = paused))
    refusing.write = true
    expect((await chat.turn(thread, 'go on', { goes })).stop).toBe('stopped')
    refusing.write = false
    expect(sent()).toEqual(['go on'])
  })
  test('a chat whose words do not go after all is at rest again, and asks for its lock no more than it writes (lxorb/orden-issues#3330)', async () => {
    const locks = fakeLocks()
    let asks = 0
    const request = (name: string, ...rest: [LockGrantedCallback<unknown>]) =>
      name.startsWith('orden-ai-answer:') && ++asks > 20 ? new Promise(() => undefined) : locks.request(name, ...rest)
    withLocks({ request, query: () => locks.query() })
    const { chat, thread } = await asked()
    const before = asks
    refusing.write = true
    thread.goal = goal
    await chat.turn(thread, 'go on', { goes: () => true }).then(() => {
      thread.goal = { ...goal, state: 'paused' }
      chat.touched(thread)
    })
    await settled()
    expect([asks - before, chat.answers(chat.head!), sent()]).toEqual([2, false, []])
    refusing.write = false
  })
  const other = { condition: 'Other', id: 'other', started: 2, state: 'pursuing' as const }
  const cleared = { state: 'cleared' as const }
  test.each([
    ['set there', other, { turns: 3 }, other],
    ['set there, the one before cleared here,', other, cleared, other],
    ['set here', { turns: 3 }, other, other],
    ['cleared there', cleared, { turns: 3 }, cleared],
    ['cleared there, spent here,', cleared, { state: 'budget_limited' as const }, cleared],
    ['cleared here, gone on with there,', { began: 2 }, cleared, cleared],
    ['gone on with here', { reason: 'Herons' }, { turns: 3 }, { turns: 3 }],
    ['paused here', { turns: 3 }, { state: 'paused' as const }, { state: 'paused' }],
  ])(
    'a goal %s stands, whatever the other window still had to write about it (lxorb/orden-issues#3333)',
    async (_, there, here, stands) => {
      const { chat, id, thread } = await asked()
      await lockedByB(`orden-ai-goal:${id}`)
      thread.goal = { ...goal, began: 1 }
      chat.touched(thread)
      await waitFor(() => expect(onDisk(id)?.goal?.began).toBe(1))
      await settled()
      changedByB(id, (one) => Object.assign(one.goal!, there))
      thread.goal = { ...thread.goal, ...here }
      chat.touched(thread)
      await settled()
      expect([onDisk(id)?.goal, thread.goal]).toEqual(Array(2).fill(expect.objectContaining(stands)))
    },
  )
  test('at work in the list while another window answers it, and interrupted once that window has closed, opened here or not (lxorb/orden-issues#3315)', async () => {
    const at = { answering: 'a1', answeringAt: Date.now() }
    const { id } = await working(at)
    const locks = [`orden-ai-answer:${id}`, `orden-ai-waits:${id}:window-b`, 'orden:window:window-b']
    const over = await Promise.all(locks.map(lockedByB))
    const chat = await opened()
    await waitFor(() => expect(chat.states.get(id)).toBe('running'))
    await chat.openThread(id, false)
    expect(chat.head?.answer).toBe('a1')
    fromWindowB('hello', {})
    await settled()
    vi.useFakeTimers()
    fromWindowB('bye', {})
    await elapse(5_000)
    expect(chat.states.get(id)).toBe('running')
    for (const free of over) free()
    await elapse(5_000)
    expect(chat.states.get(id)).toBe('interrupted')
    expect(chat.head?.answer).toBeNull()
  })
  test('at work, not interrupted, while its answer is in hand here, opened or asked after', async () => {
    const { claimAnswer } = await import('../chat/claims')
    const { id } = await working({ answering: 'a1' })
    const claim = await claimAnswer(id)
    onTestFinished(() => claim?.release())
    const chat = await opened()
    await waitFor(() => expect(chat.every.map((one) => one.id)).toEqual([id]))
    await chat.openThread(id, false)
    expect(chat.every[0]?.state).toBe('running')
    chat.showThreads()
    await settled()
    expect(chat.every[0]?.state).toBe('running')
  })
})
describe('switching a long chat to another model', () => {
  async function long(turns: Turn[] = []) {
    const chat = await opened()
    const thread = chat.ensure()
    Object.assign(thread, { turns, usage: { ...thread.usage, input: 50_000, output: 1_000 } })
    ticking.answer = { id: 'cancel', ticked: false }
    return { chat, thread }
  }
  test('asks first by /model, and switches nothing on no', async () => {
    const { chat, thread } = await long()
    chat.known.by = { p: [{ id: 'other', name: 'Other' } as never] }
    expect(chat.modelNamed('other')).toBe(true)
    await waitFor(() => expect(ticking.asked).toHaveLength(1))
    expect(thread.model).toBe('m')
  })
  test('asks first by Ask again with another model, and asks nothing again on no', async () => {
    const { chat, thread } = await long([you('go'), model()])
    chat.retry({ provider: 'p', id: 'other' })
    await waitFor(() => expect(ticking.asked).toHaveLength(1))
    await settled()
    expect(thread.model).toBe('m')
    expect(sent()).toEqual([])
  })
})
describe('a chat in the list the moment it changes (#1111)', () => {
  test('is there at once when it is made and left with Back, the answer still to come', async () => {
    const chat = await opened()
    await waitFor(() => expect(chat.head).not.toBeNull())
    const held = holds()
    say(chat, 'plan the week')
    const { id } = chat.thread!
    await waitFor(() => expect(chat.head?.kept).toBe(true))
    chat.newThread()
    expect(listed(chat)).toEqual([id])
    chat.showThreads()
    await settled()
    expect(listed(chat)).toEqual([id])
    held.end()
    await rests(chat)
    expect(listed(chat)).toEqual([id])
  })
  test('stays there while its first message waits, stopped before it was sent, and only so long (lxorb/orden-issues#3081)', async () => {
    const chat = await opened()
    gathers()
    say(chat, 'plan the week')
    const { id } = chat.thread!
    chat.stop()
    await rests(chat)
    expect(listed(chat)).toEqual([id])
    chat.newThread()
    chat.showThreads()
    await settled()
    expect(listed(chat)).toEqual([id])
    await chat.openThread(id)
    expect(queue(chat)).toEqual(['plan the week'])
    chat.unqueue(chat.queue[0]!.id)
    expect(chat.heads).toEqual([])
  })
  test('renamed, pinned, archived, brought back and deleted, is so in the list at once', async () => {
    const garden = await had('home', 'Garden', 1_000)
    const plan = await had('work', 'Plan', 2_000)
    const chat = await opened(['work', 'home'])
    await waitFor(() => expect(chat.heads).toHaveLength(2))
    const line = (id: string) => chat.heads.find((one) => one.id === id)
    await chat.rename('Allotment', garden.id)
    expect(line(garden.id)?.title).toBe('Allotment')
    chat.showThreads()
    await chat.pin(plan.id)
    await settled()
    expect(line(plan.id)?.pinned).toBeGreaterThan(0)
    void chat.archive(garden.id)
    await waitFor(() => expect(line(garden.id)?.archived).toBe(true))
    void chat.archive(garden.id, false)
    await waitFor(() => expect(chat.states.get(garden.id)).toBe('done'))
    const removing = chat.remove(plan.id)
    await waitFor(() => expect(line(plan.id)).toBeUndefined())
    await removing
    expect(line(plan.id)).toBeUndefined()
  })
})
test('a chat acted on from a list is the one meant, whatever is open and still answering (lxorb/orden-issues#3347)', async () => {
  const herons = await given([you('Where do herons nest?', 'g1')], { title: 'Herons', space: 'home' })
  const { chat, id } = await asked()
  await waitFor(() => expect(listed(chat)).toContain(herons.id))
  const held = holds()
  chat.send('go on')
  await sends('go on')
  await chat.exportThread(herons.id)
  expect(place.noteFrom.mock.lastCall).toEqual([expect.stringContaining('Where do herons nest?'), '/notes/Home'])
  expect(chat.thread?.id).toBe(id)
  await chat.branch(undefined, undefined, id)
  expect(chat.thread?.id).toBe(id)
  await chat.branch(undefined, undefined, herons.id)
  expect(chat.thread).toMatchObject({ title: 'Herons', space: 'home', turns: [{ id: 'g1' }] })
  expect(chat.thread?.id).not.toBe(herons.id)
  const branching = chat.branch(undefined, undefined, herons.id)
  await chat.openThread(id)
  await branching
  expect(chat.thread?.id).toBe(id)
  expect(chat.heads.filter((one) => one.title === 'Herons')).toHaveLength(3)
  place.noteFrom.mockResolvedValueOnce(null)
  await chat.exportThread(herons.id)
  expect(chat.thread?.id).toBe(herons.id)
  expect(says(chat.thread)).toContain('Save as a note: you can only read this space')
  expect(held.signals[0]?.aborted).toBe(false)
  expect(chat.running).toEqual([id])
})
describe('a chat started outside the panel', () => {
  test('learns the spaces itself where the panel was never drawn', async () => {
    const chat = await launched()
    const { thread, ended } = chat.startHere('Hello', [], none)
    expect(thread.space).toBe('work')
    expect(listed(chat)).toEqual([thread.id])
    await ended
  })
  test('draws two watched chats at once, each as it goes on', async () => {
    const chat = await opened()
    const started = [chat.startHere('One', [], none), chat.startHere('Two', [], none)] as const
    const [unwatch] = started.map(({ thread }) => chat.watch(thread))
    for (const { ended } of started) await ended
    for (const { thread } of started) await waitFor(() => expect(chat.watched[thread.id]?.turns.length).toBe(2))
    unwatch?.()
    expect(Object.keys(chat.watched)).toEqual([started[1].thread.id])
  })
  test('is watched until the last who watches it lets go, each for itself alone', async () => {
    const chat = await opened()
    const { thread, ended } = chat.startHere('One', [], none)
    const first = chat.watch(thread)
    await ended
    const second = chat.peek(thread.id)
    await settled()
    second()
    second()
    expect(Object.keys(chat.watched)).toEqual([thread.id])
    first()
    expect(Object.keys(chat.watched)).toEqual([])
  })
})
describe('a running chat', () => {
  async function running() {
    const { chat, id } = await asked()
    const { signals } = holds()
    chat.send('go on')
    await sends('go on')
    return { chat, id, signals, stopped: await works(id) }
  }
  const helpersHere = async () => (await import('../helpers/helpers.svelte')).helpers
  const look = { parent: null, space: 'work', prompt: 'Look', description: 'look', model: '', mode: 'approve' } as const
  async function helperOf(id: string, run: () => Promise<Ended>) {
    const helpers = await helpersHere()
    const offered = () => Promise.resolve([{ provider, models: [] }])
    const started = await helpers.start({ ...look, asking: id }, { offered, run })
    if ('refused' in started) throw new Error(started.refused)
    return started
  }
  test('stopped while the models for a helper are looked up, starts no helper', async () => {
    const { chat, id } = await running()
    const helpers = await helpersHere()
    const { over, go } = later<[]>()
    const run = vi.fn()
    const started = helpers.start({ ...look, asking: id }, { offered: () => over, run })
    chat.stop()
    go([])
    expect(await started).toEqual({ refused: 'the chat was stopped' })
    expect(run).not.toHaveBeenCalled()
  })
  test('is not compacted, nor branched from its last turn, nor edited, while it answers', async () => {
    const { chat, id } = await running()
    const compact = vi.spyOn(engine, 'compact')
    chat.compact()
    await chat.branch()
    chat.startEdit('u1')
    await settled()
    expect(compact).not.toHaveBeenCalled()
    expect(chat.running).toEqual([id])
    expect(chat.thread?.id).toBe(id)
    expect(chat.editing).toBeNull()
  })
  test('archived, stops its answer, its loop, its goal and its helpers, and tells the other windows', async () => {
    const { chat, id, signals, stopped } = await running()
    void chat.archive(id)
    await waitFor(() => expect(chat.thread?.id).not.toBe(id))
    await stopped()
    expect(signals[0]?.aborted).toBe(true)
    expect(toldOthers('thread-stopped')).toContainEqual(expect.objectContaining({ id }))
  })
  test('deleted, stops its answer, its loop and its goal', async () => {
    const { chat, id, signals, stopped } = await running()
    await chat.remove(id)
    await stopped()
    expect(signals[0]?.aborted).toBe(true)
  })
  test('stopped in another window, stops here what it runs here, its helpers too, and tells nobody again', async () => {
    const { chat, id, signals, stopped } = await running()
    const helped = holds()
    const started = await helperOf(id, (...[thread, text]: unknown[]) => chat.turn(thread as Thread, text as string))
    expect(started.parent).toBe(id)
    await waitFor(() => expect(helped.signals).toHaveLength(1))
    const told = toldOthers('thread-stopped').length
    stoppedCalls.length = 0
    fromWindowB('thread-stopped', { id })
    await stopped()
    await waitFor(() => expect(helped.signals[0]?.aborted).toBe(true))
    expect(signals[0]?.aborted).toBe(true)
    expect(toldOthers('thread-stopped')).toHaveLength(told)
    expect(stoppedCalls).toEqual([started.id])
  })
  test.each(['stop', 'archive', 'remove'] as const)(
    'on %s, tells the crate to end the calls of the chat and of each helper under it, once each, and that a deleted chat is gone with its Always (lxorb/orden-issues#2188)',
    async (how) => {
      const { chat, id } = await asked()
      const started = await helperOf(id, () => new Promise(() => undefined))
      stoppedCalls.length = 0
      void chat[how]()
      await waitFor(() => expect([...stoppedCalls].sort()).toEqual([id, started.id].sort()))
      expect(goneCalls).toEqual(how === 'remove' ? [id] : [])
      const released = () => engine.release.mock.calls.map(([one]) => one.id)
      if (how === 'stop') expect(released()).not.toContain(id)
      else await waitFor(() => expect(released()).toContain(id))
    },
  )
})
describe('a chat whose provider changed under it', () => {
  test('is sent with a model that provider knows, not the one it had before', async () => {
    const { chat, thread } = await asked()
    thread.model = 'default'
    engine.models = () =>
      Promise.resolve([{ id: 'm', name: 'M', window: 1_000, efforts: ['auto'], images: false, fast: false }])
    chat.send('go on')
    await sends('go on')
    expect(engine.send.mock.calls[0]?.[0].model).toBe('m')
  })
  test('goes on with the usual model of its provider where the one picked last is gone, and so does a new chat', async () => {
    const { chat, thread } = await asked()
    await chat.chooseModel('p', 'gone/m')
    const listed = { window: 1_000, efforts: ['auto' as const], images: false, fast: false }
    engine.models = () => Promise.resolve(['a', 'm'].map((id) => ({ id, name: id, ...listed })))
    chat.send('go on', thread)
    await sends('go on')
    expect(engine.send.mock.calls[0]?.[0].model).toBe('m')
    expect((await opened()).head?.model).toBe('m')
  })
  test.each([
    ['Sonnet', { model: 'claude-sonnet-5-6', effort: 'high' }],
    ['nothing like it', { model: 'm', effort: 'high' }],
  ])('is sent a command that names the model %s with the model that means', async (name, meant) => {
    const { chat, thread } = await asked()
    const listed = { window: 1_000, efforts: ['auto', 'high'], images: false, fast: false }
    const models = [
      { id: 'm', name: 'M', ...listed },
      { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', ...listed },
    ]
    engine.models = () => Promise.resolve(models)
    const held = holds()
    chat.send('go on', thread, { model: name, effort: 'high' })
    await sends('go on')
    expect(held.thread).toMatchObject(meant)
  })
  test('is asked again with another provider through retryWith, its models listed or not', async () => {
    const { chat } = await asked()
    chat.send('go on')
    await rests(chat)
    chat.retryWith('p')
    await sends('go on', 'go on')
    expect(engine.send.mock.calls[1]?.[0].provider).toBe('p')
  })
})
test('a message sent shows as waiting until the chat shows it, never as neither', async () => {
  const chat = await opened()
  const seen: boolean[] = []
  engine.send.mockImplementationOnce((thread, draft, on) => {
    answerTurns(thread, draft, on)
    seen.push(
      chat.turns.some((one) => one.draft === draft),
      chat.pending[thread.id] !== undefined,
    )
    on({ type: 'done', stop: 'end' })
    return Promise.resolve()
  })
  chat.send('Herons?')
  await waitFor(() => expect(seen).toEqual([true, false]))
  await waitFor(() => expect(words(chat.thread)).toEqual(['Herons?']))
  await waitFor(() => expect(Object.keys(chat.pending)).toEqual([]))
})
describe('a chat not written yet', () => {
  async function quickly() {
    const chat = await opened()
    await waitFor(() => expect(chat.head).not.toBeNull())
    answers('Herons fish.')
    const { thread, ended } = chat.startHere('What do herons eat?', [], none)
    return { chat, thread, id: thread.id, ended, unwatch: chat.watch(thread) }
  }
  test('opens, is listed, named and read as it is, and is let go of once written', async () => {
    const go = slowly('write')
    const { chat, thread, id, ended, unwatch } = await quickly()
    await rests(chat)
    unwatch()
    await chat.openThread(id)
    expect(chat.thread).toBe(thread)
    chat.newThread()
    expect(chat.heads.find((one) => one.id === id)?.words).toContain('Herons fish.')
    await chat.rename('Herons', id)
    const { latestThread } = await import('../chat/threads')
    expect(says(await latestThread('work', id))).toContain('Herons fish.')
    go()
    await ended
    await waitFor(() => expect(chat.threadOf(id)).toBeNull())
    expect(onDisk(id)?.title).toBe('Herons')
    await chat.openThread(id)
    expect(says(chat.thread)).toContain('Herons fish.')
  })
  const old = (space: string, text: string) => ({ [space]: [{ role: 'you', text }] })
  const oldPanel = JSON.stringify({ spaces: old('work', 'What do herons eat?') })
  test('of the old ask panel stays there until the disk takes it', async () => {
    const spaces = { ...old('work', 'What do herons eat?'), ...old('home', 'When do egrets sleep?') }
    localStorage.setItem('orden:ask', JSON.stringify({ spaces }))
    refusing.write = true
    await opened()
    await settled()
    expect(localStorage.getItem('orden:ask')).toContain('herons')
    refusing.write = false
    for (const chat of await Promise.all([opened(['work', 'home']), opened(['work', 'home'])]))
      await waitFor(() => expect(titles(chat).sort()).toEqual(['What do herons eat?', 'When do egrets sleep?']))
    expect(localStorage.getItem('orden:ask')).toBeNull()
  })
  test('of the old ask panel is not taken over again once it was continued', async () => {
    localStorage.setItem('orden:ask', oldPanel)
    const chat = await opened()
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    await chat.rename('Herons', chat.heads[0]?.id)
    await settled()
    localStorage.setItem('orden:ask', oldPanel)
    await opened()
    await waitFor(() => expect(localStorage.getItem('orden:ask')).toBeNull())
    expect(onDisk('ask-work')?.title).toBe('Herons')
  })
  test('of the old ask panel is not written over a file that cannot be read', async () => {
    localStorage.setItem('orden:ask', oldPanel)
    kept.set('work', new Map([['ask-work', { head: null, body: '{"title":"Her' }]]))
    readIds.length = 0
    await opened()
    await waitFor(() => expect(readIds.filter((one) => one === 'ask-work').length).toBeGreaterThan(1))
    await settled()
    expect(bodyOf('ask-work')).toBe('{"title":"Her')
    expect(localStorage.getItem('orden:ask')).toBe(oldPanel)
  })
  test('deleted before anything was said in it gives way to one that can be asked in', async () => {
    const chat = await opened()
    const id = chat.thread?.id
    await chat.remove()
    expect(chat.thread?.id).not.toBe(id)
    chat.send('Hello')
    await sends('Hello')
  })
  test('stays while the disk refuses it, and is written and let go of when the disk takes it', async () => {
    const { chat, id, ended, unwatch } = await quickly()
    refusing.write = true
    await ended
    unwatch()
    await chat.openThread(id)
    expect(says(chat.thread)).toContain('Herons fish.')
    chat.newThread()
    chat.showThreads()
    await waitFor(() => expect(listed(chat)).toContain(id))
    expect(chat.threadOf(id)).not.toBeNull()
    expect(bodyOf(id)).not.toContain('Herons fish.')
    refusing.write = false
    const { writeOwed, written } = await import('../../../parting/src/api')
    writeOwed()
    await written()
    expect(bodyOf(id)).toContain('Herons fish.')
    expect(chat.threadOf(id)).toBeNull()
  })
  test('is written again by itself after the disk refused it', async () => {
    vi.resetModules()
    const { keepThread, newThread, owedThread } = await import('../chat/threads')
    vi.useFakeTimers()
    const thread = newThread('work', 'p', 'm')
    refusing.write = true
    await expect(keepThread(thread)).rejects.toThrow('the disk is full')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(owedThread(thread.id)).toBe(thread)
    refusing.write = false
    await vi.advanceTimersByTimeAsync(120_000)
    expect(owedThread(thread.id)).toBeNull()
    expect(bodyOf(thread.id)).not.toBe('')
  })
  test('sends next the words steered into an answer asked again that failed before it said anything', async () => {
    const { chat, thread } = await asked([model('Herons fish.')])
    const again = holds()
    steers(again)
    answers('Egrets too.')
    chat.retry()
    await sends('old question')
    chat.text = 'and egrets?'
    chat.steer()
    await waitFor(() => expect(chat.steering[thread.id]).toEqual([]))
    await settled()
    expect(chat.waiting().map((one) => one.text)).toEqual(['and egrets?'])
    again.refuse(new Error('down'))
    await sends('old question', 'and egrets?')
    expect(says(chat.thread)).toContain('Herons fish.')
    await rests(chat)
    await settled()
    expect(chat.waiting()).toEqual([])
    expect(engine.send).toHaveBeenCalledTimes(2)
  })
  test('whose delete was refused keeps the answer that ended meanwhile', async () => {
    const { chat, id } = await asked()
    const held = holds()
    chat.send('What do herons eat?')
    await sends('What do herons eat?')
    chat.newThread()
    const { over, go } = later()
    Object.assign(refusing, { delete: true, after: over })
    const removing = chat.remove(id)
    held.tell({ kind: 'text', text: 'Herons fish.' })
    held.end({ type: 'done', stop: 'stopped' })
    await rests(chat)
    await settled()
    go()
    await removing
    await waitFor(() => expect(bodyOf(id)).toContain('Herons fish.'))
    await chat.openThread(id)
    expect(says(chat.thread)).toContain('Herons fish.')
  })
  test('in another window opens with what that window wrote while it was read here', async () => {
    const { id } = await had('work', 'Herons', 1_000)
    const chat = await opened()
    await waitFor(() => expect(chat.heads).toHaveLength(1))
    chat.newThread()
    await settled()
    const go = slowly('read')
    const opening = chat.openThread(id)
    await waitFor(() => expect(disk.held.size).toBe(1))
    changedByB(id, (thread) => (thread.title = 'Herons and kestrels'))
    fromWindowB('thread-written', { id })
    go()
    await opening
    expect(chat.thread?.title).toBe('Herons and kestrels')
  })
  test('is listed as it was let go of, not as a list read before that says', async () => {
    const { chat, id } = await asked()
    await waitFor(() => expect(titles(chat)).toEqual(['Plan']))
    const go = slowly('list')
    chat.showThreads()
    slow.list = null
    await chat.rename('Herons', id)
    chat.newThread()
    await waitFor(() => expect(chat.threadOf(id)).toBeNull())
    go()
    await settled()
    expect(titles(chat)).toEqual(['Herons'])
  })
})
