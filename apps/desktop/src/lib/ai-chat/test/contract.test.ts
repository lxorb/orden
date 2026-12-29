import { beforeEach, describe, expect, test, vi } from 'vitest'
import { askPart, chatReplies, chatsUnread, helperRun, lookAtLaunch, type Panel } from '../src/api'
import { type Chat, dropped, isHeld, isLive, isQueued, next, START, type TurnEvent, type Word } from '../src/chat/turn'

const LOCAL = {
  id: 'compatible-1',
  kind: 'compatible',
  name: 'Ollama',
  model: 'llama',
  baseUrl: 'http://x',
} as const
const world = vi.hoisted((): { parent: unknown; children: unknown[] } => ({ parent: null, children: [] }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    spaces: [{ id: 'Notes', root: '/n' }],
  },
}))
const programs = vi.hoisted(() => ({ released: [] as string[] }))
vi.mock('../src/store/setup', () => ({
  engineOf: () =>
    Promise.resolve({
      models: () => Promise.resolve([]),
      send: () => Promise.resolve(),
      steer: () => Promise.resolve(false),
      compact: () => Promise.resolve(),
      release: (thread: { id: string }) => void programs.released.push(thread.id),
    }),
}))
const providerFetched = vi.hoisted(() => [] as string[])
const invoked = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[])
vi.mock('../../platform/src/api', () => ({
  invoke: (command: string, args: Record<string, unknown>) => {
    invoked.push({ command, args })
    if (command === 'agents_answer' && args.id === 'q-gone') return Promise.reject(new Error('no such question'))
    if (command === 'ai_cli_open') programLine.out = args.output as { onmessage: (value: unknown) => void }
    if (command === 'ai_cli_say' && (args.say as { kind?: string }).kind === 'turn') {
      setTimeout(() => {
        for (const line of PROGRAM_ANSWER) programLine.out?.onmessage({ kind: 'line', line })
      }, 0)
    }
    return Promise.resolve({ content: [], isError: false })
  },
}))
const programLine = vi.hoisted(() => ({ out: null as { onmessage: (value: unknown) => void } | null }))
const PROGRAM_ANSWER = vi.hoisted(() => [
  JSON.stringify({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Herons wait.' } },
  }),
  JSON.stringify({ type: 'result', subtype: 'success', is_error: false }),
])
vi.mock('../../ai-providers/src/api', () => ({
  providerFetch: (url: string, init?: RequestInit) => {
    providerFetched.push(url)
    return fetch(url, init)
  },
  ai: (() => {
    const local = { id: 'compatible-1', kind: 'compatible', name: 'Ollama', model: 'llama', baseUrl: 'http://x' }
    const login = () => Promise.resolve('claude-code/')
    return { providers: [local], provider: () => local, providerFor: () => local, login }
  })(),
}))
const rewinds = vi.hoisted(() => [] as unknown[])
vi.mock('../src/review/index', () => ({
  editMessage: () => Promise.resolve(),
  openRewind: (...args: unknown[]) => void rewinds.push(args),
  switchBranch: () => true,
}))
vi.mock('../src/store/chat.svelte', () => ({
  chat: {
    threadOf: (id: string) => ((world.parent as { id: string } | null)?.id === id ? world.parent : null),
    turn: (thread: unknown) => {
      world.children.push(thread)
      return Promise.resolve({ stop: 'end', turn: null })
    },
  },
}))
beforeEach(() => {
  world.parent = null
  world.children.length = 0
})
describe('the unread mark', () => {
  test('stays off while there is no space to look in', async () => {
    await lookAtLaunch([])
    expect(chatsUnread.any).toBe(false)
  })
  test('is what the Ask panel’s sidebar part says, beside its archive, new chat and threads tools', () => {
    expect(askPart.unread?.()).toBe(false)
    chatsUnread.any = true
    expect(askPart.unread?.()).toBe(true)
    chatsUnread.any = false
    expect(askPart.tools?.map((one) => [one.id, one.label, one.command])).toEqual([
      ['archive-chat', 'Archive chat', undefined],
      ['new-chat', 'New chat', undefined],
      ['threads', 'Chats', 'app.ask'],
    ])
    expect(askPart.tools?.[0]?.shown?.()).toBe(false)
    expect(typeof askPart.toTab).toBe('function')
  })
})
describe('a reply drafted for a chat', () => {
  test('sends nothing while no module lends the chats', async () => {
    const { draftReply } = await chatReplies()
    const sent: string[] = []
    const panel = { send: (text: string) => void sent.push(text) } as Partial<Panel> as Panel
    const thread = { id: 't1', turns: [] } as unknown as Parameters<typeof draftReply>[1]
    await expect(draftReply(panel, thread, 'c1', 'say yes')).resolves.toBe(false)
    expect(sent).toEqual([])
  })
})
describe('an answer naming a path on another host', () => {
  const ELSEWHERE = [
    '\\\\server\\share\\a.md',
    '//server/share/a.md',
    '\\/server/share',
    '/\\server\\share',
    '\\\\?\\UNC\\server\\share\\a.md',
    '\\\\.\\UNC\\server\\share',
    'file://server/share/a.md',
    'file:///C:/a.md',
  ]
  test('is never a link, nor placed anywhere, on any system, in words or in code', async () => {
    const { placeOf, withPaths } = await import('../src/store/paths')
    for (const system of ['windows', 'macos', 'linux']) {
      const here = {
        root: system === 'windows' ? 'C:\\Notes' : '/Users/me/Notes',
        system,
        spaces: [{ root: system === 'windows' ? 'C:\\Notes' : '/Users/me/Notes' }],
        holds: () => true,
        opens: () => true,
        reveals: true,
      }
      for (const path of ELSEWHERE) {
        const written = path.replace(/&/g, '&amp;')
        expect(withPaths(`<p>${written}</p><p><code>${written}</code></p>`, here)).not.toContain('data-path')
        expect(placeOf(path, here, system === 'windows' ? 'C:\\Users\\me' : '/Users/me')).toBeNull()
      }
    }
  })
})
describe('a helper', () => {
  test('never reaches a tool its parent chat may not, nor works in a wider mode', async () => {
    const { newThread } = await import('../src/chat/threads')
    const parent = {
      ...newThread('Notes', LOCAL.id, 'llama', 'auto', 'approve'),
      without: ['browser_open', 'edit_note'],
      only: ['read_note', 'edit_note', 'list_tasks'],
    }
    world.parent = parent
    const { runAgent } = await helperRun()
    const said = await runAgent({ prompt: 'Find the herons.' }, { thread: parent.id, mode: 'full' })
    expect(said).not.toHaveProperty('refused')
    const child = world.children[0] as typeof parent
    expect(child.parent).toBe(parent.id)
    expect(child.mode).toBe('approve')
    expect(child.without).toEqual(expect.arrayContaining(['browser_open', 'edit_note']))
    expect(child.only).toEqual(['read_note', 'edit_note', 'list_tasks'])
    const listed: string[][] = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      if (url.includes('/models')) return Promise.resolve(new Response(JSON.stringify({ data: [{ id: 'llama' }] })))
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
        tools?: { function: { name: string } }[]
      }
      listed.push((body.tools ?? []).map((one) => one.function.name))
      const said = [
        { choices: [{ delta: { content: 'Herons.' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ]
      return Promise.resolve(
        new Response(said.map((one) => `data: ${JSON.stringify(one)}\n\n`).join('') + 'data: [DONE]\n\n'),
      )
    })
    const { createApiEngine } = await import('../src/chat/engine')
    const tool = (name: string) => ({ name, description: name, inputSchema: { type: 'object' } })
    const engine = createApiEngine({
      provider: (id) => (id === LOCAL.id ? LOCAL : null),
      tools: {
        list: () =>
          Promise.resolve({
            instructions: '',
            tools: [tool('read_note'), tool('browser_open'), tool('edit_note'), tool('run_terminal')],
          }),
        call: () => Promise.resolve({ text: '', images: [], error: false }),
        context: () => Promise.resolve(''),
      },
    })
    await engine.send(
      child,
      { text: 'Find the herons.', attachments: [] },
      () => undefined,
      new AbortController().signal,
    )
    vi.unstubAllGlobals()
    expect(listed).toEqual([['read_note']])
  })
})
describe('a chat that runs', () => {
  async function opened() {
    const { chat } = await import('../src/store/chat.svelte')
    Reflect.deleteProperty(chat, 'adopt')
    const { newThread } = await import('../src/chat/threads')
    const thread = newThread('Notes', LOCAL.id, 'llama', 'auto', 'approve')
    thread.turns = [{ id: 'u1', role: 'you', at: 1, parts: [], draft: { text: 'Herons?', attachments: [] } }]
    chat.adopt(thread, true)
    return { chat, thread }
  }
  test('refuses a rewind and another branch while it answers', async () => {
    const { chat, thread } = await opened()
    rewinds.length = 0
    chat.running = [thread.id]
    expect(chat.answers(thread)).toBe(true)
    chat.rewind('u1')
    expect(chat.switchBranch(thread, 'u1', 1)).toBe(false)
    expect(rewinds).toEqual([])
    chat.running = []
    expect(chat.switchBranch(thread, 'u1', 1)).toBe(true)
    chat.rewind('u1')
    expect(rewinds).toHaveLength(1)
  })
})
type Kind = 'reader' | 'program' | 'again'
interface Window {
  chat: Chat
  memory: string[]
  old: string[] | null
  owed: boolean
  asleep: boolean
  stopped: boolean
  runs: string | null
}
interface World {
  windows: Window[]
  most: number
  owner: number | null
  file: string[]
  said: Kind[]
  told: string[]
  faults: number
  gone: boolean
}
type Step = [name: string, world: World]
const ENDS = ['refused', 'settled', 'gone']
class Broken extends Error {}
const law = (holds: boolean, name: string): void => {
  if (!holds) throw new Broken(name)
}
const settle = () => undefined
const work = () => Promise.resolve({ stop: 'end' as const, turn: null })
const KINDS: readonly Kind[] = ['reader', 'program', 'again']
const NEW: Window = {
  chat: START,
  memory: [],
  old: null,
  owed: false,
  asleep: false,
  stopped: false,
  runs: null,
}
function wordOf(id: string, kind: Kind): Word {
  return {
    id,
    at: 'next',
    text: id,
    chips: [{ kind: 'words', id, label: id, text: id }],
    around: { front: null, selection: '' },
    ...(kind === 'program' ? { settle } : {}),
    ...(kind === 'again' ? { settle, work } : {}),
  }
}
const ids = (words: readonly Word[]) => words.map((one) => one.id)
const union = (...lists: (readonly string[])[]) => [...new Set(lists.flat())].sort()
const isReader = (world: World, id: string) => world.said[Number(id)] === 'reader'
const runOf = ({ turn }: Chat) => ('run' in turn ? turn.run : 0)
const isIn = ({ turn }: Chat) => turn.at === 'answering' || turn.at === 'asking' || turn.at === 'stopping'
const keyIn = ({ chat, memory, old, owed, asleep, stopped, runs }: Window) =>
  JSON.stringify([
    chat.turn,
    chat.words.map((word) => [word.id, word.at, word.edit === undefined ? 0 : 1, word.chips.length]),
    memory.join(),
    old,
    [owed, asleep, stopped].map(Number).join(''),
    runs,
  ])
function keyOf({ windows, owner, file, said, told, faults, gone }: World): string {
  const keys = windows.map((one, at) => `${keyIn(one)}${owner === at ? ' holds the lock' : ''}`).sort()
  return [...keys, file.join(), said.join(), told.join(), faults, gone].join('|')
}
function renumbered({ turn, words, runs }: Chat): Chat {
  return 'run' in turn && turn.run === runs ? { turn: { ...turn, run: 1 }, words, runs: 1 } : { turn, words, runs: 1 }
}
function stepsOf(world: World): Step[] {
  const out: Step[] = []
  const change = (name: string, at: number, more: Partial<World>, mine: Partial<Window>, ...events: TurnEvent[]) => {
    const was = world.windows[at]
    if (!was) return
    const now: Window = { ...was, ...mine }
    const then: World = { ...world, windows: world.windows.map((one, i) => (i === at ? now : one)), ...more }
    for (const event of events) {
      const before = now.chat
      now.chat = next(before, event)
      then.told = union(then.told, ids(dropped(before, now.chat).filter((one) => one.settle)))
      const began = now.chat.turn.at === 'claiming' && now.chat.turn !== before.turn
      const going = now.chat.words.find((one) => one.at === 'going')
      law(!began || !!going, 'a turn always has something to ask')
      law(!began || now.chat.runs > before.runs, 'every turn has a number of its own')
      if (event.type === 'stop') {
        law(!now.chat.words.some((word) => isQueued(word) && word.settle), 'a program hears of Stop at once')
        law(now.chat.turn.at !== 'waiting', 'nothing waits on its own after Stop')
      }
      const programs = ({ words }: Chat) => ids(words.filter((one) => one.at === 'next' && one.settle && !one.work))
      const isOn = programs(before).every((id) => programs(now.chat).includes(id))
      law(event.type !== 'end' || isOn, 'a program still goes when an answer before it is refused')
      const isOver = 'run' in before.turn && !('run' in now.chat.turn)
      law(!isOver || ENDS.includes(event.type), 'a turn is over only once its run says so')
      law(
        !(began && now.stopped && !going?.settle),
        'nothing of the reader is asked after Stop until the reader says so',
      )
    }
    now.chat = renumbered(now.chat)
    if (then.owner === at && !isHeld(now.chat.turn)) then.owner = null
    out.push([`${String(at)} ${name}`, then])
  }
  for (const [at, one] of world.windows.entries()) {
    const { chat, memory, old } = one
    const ours = old ?? memory
    const { turn, words } = chat
    const run = runOf(chat)
    const over = { runs: null, memory: ours, old: null }
    const told = one.runs !== null && !isReader(world, one.runs) ? union(world.told, [one.runs]) : world.told
    const go = (name: string, event: TurnEvent, mine: Partial<Window> = {}, more: Partial<World> = {}) =>
      change(name, at, more, mine, event)
    if (one.asleep) {
      go('wakes without its lock', { type: 'lost', run }, { asleep: false })
      continue
    }
    if (world.said.length < world.most && !world.gone)
      for (const kind of KINDS) {
        const word = wordOf(String(world.said.length), kind)
        const isDropped = kind === 'again' && !['rest', 'limited', 'waiting', 'ending', 'withdrawn'].includes(turn.at)
        const stopped = kind !== 'reader' && one.stopped
        go(
          `says ${kind}`,
          { type: 'say', word },
          { stopped },
          {
            said: [...world.said, kind],
            ...(isDropped ? { told: union(world.told, [word.id]) } : {}),
          },
        )
      }
    go('stop', { type: 'stop' }, { stopped: true })
    for (const word of words) {
      if (!isQueued(word) || word.work) continue
      go(`go ${word.id}`, { type: 'go', id: word.id }, { stopped: false })
      if (word.edit === undefined) go(`edit ${word.id}`, { type: 'edit', id: word.id, text: word.text })
      else {
        go(`save ${word.id}`, { type: 'save' })
        go(`leave ${word.id}`, { type: 'leave' })
      }
      if (!word.settle) go(`steer ${word.id}`, { type: 'steer', word }, { stopped: false })
    }
    if (turn.at === 'limited') go('wait', { type: 'wait' })
    if (turn.at === 'waiting') go('unwait', { type: 'unwait' })
    const isTaken = world.owner !== null && world.owner !== at
    const read = one.owed ? union(world.file, memory) : world.file
    const both = { memory: read, owed: read.length > world.file.length }
    const file: TurnEvent = { type: 'file', ids: world.file, whole: !both.owed }
    if (!isHeld(turn) && turn.at !== 'lost') {
      if (isTaken) change('reads, marked', at, {}, both, file, { type: 'taken' })
      change('reads, unmarked', at, {}, both, file, { type: 'freed' })
    }
    if (turn.at === 'claiming' && world.faults)
      go('loses what it claims', { type: 'lost', run }, {}, { faults: world.faults - 1 })
    if (turn.at === 'claiming') {
      const runs = words.find((word) => word.at === 'going')?.id ?? ''
      if (isTaken) go('is refused', { type: 'refused', run })
      else {
        law(one.runs === null, 'what a turn borrowed is back before the next')
        const isAgain = world.said[Number(runs)] === 'again'
        const mine = { ...both, runs, old: isAgain ? read : null }
        change('claims and reads', at, { owner: at }, mine, file, { type: 'claimed', run })
      }
    }
    if (turn.at === 'withdrawn') go('lets the claim go', { type: 'settled', run })
    const going = words.find((word) => word.at === 'going')
    if (isIn(chat)) {
      law(world.owner === at, 'only the window with the lock answers')
      law(one.runs !== null, 'an answer runs with what it borrowed')
      if (going) {
        if (!going.settle) law(!world.file.includes(going.id), 'no word is asked twice')
        if (!going.work) go('asked', { type: 'asked', run }, { memory: union(memory, [going.id]) })
      }
      for (const word of words)
        if (word.at === 'steering') {
          law(!world.file.includes(word.id), 'no word is steered in twice')
          go(`took ${word.id}`, { type: 'took', run, id: word.id }, { memory: union(memory, [word.id]) })
          go(`declined ${word.id}`, { type: 'declined', run, id: word.id })
        }
      if (old) change('says a first word', at, {}, { old: null })
      if (turn.at === 'answering') go('asks the reader', { type: 'ask', run })
      if (turn.at === 'asking') go('is answered', { type: 'answered', run })
      go('ends', { type: 'end', run, until: null, ids: ours }, over, { told })
      go('is at its limit', { type: 'end', run, until: 7, ids: ours }, over, { told })
    }
    if (turn.at === 'lost') go('settles without its lock', { type: 'settled', run }, { ...over, owed: false }, { told })
    if (isHeld(turn)) {
      law(world.owner === at, 'only the window with the lock writes')
      go('writes', { type: 'file', ids: ours, whole: false }, { owed: false }, { file: ours })
    }
    if (turn.at === 'ending') {
      go('settles', { type: 'settled', run }, { owed: !memory.every((id) => world.file.includes(id)) })
      if (world.faults) {
        go(
          'writes and never hears',
          { type: 'settled', run },
          { owed: true },
          { file: memory, faults: world.faults - 1 },
        )
      }
    }
    if (one.owed && !isTaken && !isHeld(turn))
      go(
        'writes what it owed',
        { type: 'file', ids: read, whole: false },
        { memory: read, owed: false },
        { file: read },
      )
    if (!world.faults) continue
    const faults = world.faults - 1
    const owner = world.owner === at ? null : world.owner
    const others = (mine: Window) => world.windows.map((other, i) => (i === at ? mine : other))
    if (world.owner === at)
      out.push([`${String(at)} sleeps`, { ...world, faults, owner, windows: others({ ...one, asleep: true }) }])
    const left = words.filter((word) => !word.settle && !world.file.includes(word.id))
    const back = left.reduceRight(
      (into, word) => next(into, { type: 'put', word: { ...word, edit: undefined } }),
      START,
    )
    const died = union(told, ids(words.filter((word) => word.settle)))
    const again = { ...NEW, chat: renumbered(back), memory: world.file }
    out.push([`${String(at)} is killed`, { ...world, faults, owner, told: died, windows: others(again) }])
  }
  if (world.faults && !world.gone) {
    const then: World = { ...world, faults: world.faults - 1, gone: true, owner: null, file: [], windows: [] }
    then.windows = world.windows.map((one) => {
      const chat = next(one.chat, { type: 'gone' })
      return { ...NEW, chat: renumbered(chat), runs: one.runs, old: one.old }
    })
    out.push(['the chat is deleted', then])
  }
  return out
}
const LATE: readonly TurnEvent[] = [
  { type: 'claimed', run: 0 },
  { type: 'refused', run: 0 },
  { type: 'ask', run: 0 },
  { type: 'lost', run: 0 },
  { type: 'end', run: 0, until: null, ids: [] },
  { type: 'settled', run: 0 },
  { type: 'stop', run: 0 },
]
function laws(world: World): void {
  const all = world.windows.flatMap((one) => ids(one.chat.words))
  const isRun = (id: string) => world.windows.some((one) => one.runs === id)
  law(new Set(all).size === all.length, 'a word is in one place')
  const attached = world.windows.flatMap((one) =>
    one.chat.words.flatMap(({ chips }) => chips.map((chip) => chip.label)),
  )
  law(attached.join() === all.join(), 'what is attached stays with its word')
  for (const id of world.said.map((_, at) => String(at))) {
    const isKept = all.includes(id) || world.file.includes(id)
    if (isReader(world, id)) law(isKept || world.gone, 'no word of the reader is lost')
    else law(isKept || world.gone || world.told.includes(id) || isRun(id), 'a program is told how its words ended')
  }
  if (world.gone) law(!all.length && !world.file.length, 'nothing is written into a chat that is gone')
  for (const [at, { chat, asleep, memory }] of world.windows.entries()) {
    const { turn, words } = chat
    law(!isHeld(turn) || asleep || world.owner === at, 'no answer without the lock')
    law(world.owner !== at || isHeld(turn), 'the lock is let go of at the end')
    const first = words.find((one) => one.at === 'next')
    const isFree = turn.at === 'rest' || turn.at === 'limited' || turn.at === 'waiting'
    for (const event of LATE) law(next(chat, event) === chat, 'a run that is over changes nothing')
    if (turn.at === 'withdrawn')
      law(next(chat, { type: 'claimed', run: turn.run }) === chat, 'what was stopped before its claim is never asked')
    if (turn.at === 'claiming') {
      const read = next(chat, { type: 'file', ids: ids(words), whole: false })
      law(next(read, { type: 'claimed', run: turn.run }) === read, 'a word the chat holds already is not asked again')
    }
    const isBetween = turn.at === 'ending' || turn.at === 'withdrawn'
    const isAgain = words.some((one) => isQueued(one) && one.work)
    law(isBetween || !isAgain, 'Ask again waits for the end of a turn and for nothing else')
    const isBack = words.some((one) => isQueued(one) && memory.includes(one.id))
    law(turn.at !== 'ending' || !isBack, 'what was asked does not come back')
    const isSaid = words.every((one) => one.at !== 'sent' || memory.includes(one.id))
    law(!isFree || isSaid, 'a word counts as asked only while its chat holds it')
    law(!isFree || !first || first.edit !== undefined, 'what may go is never left lying')
    law(isLive(turn) || !words.some((one) => one.at === 'going' || one.at === 'steering'), 'only a turn carries words')
  }
}
const isCalm = ({ windows }: World) =>
  windows.every((one) => !one.asleep && ['rest', 'limited'].includes(one.chat.turn.at))

test.each([
  { windows: [NEW, NEW], most: 2, faults: 1 },
  { windows: [NEW], most: 3, faults: 0 },
])(
  'every order of events keeps every law of a turn, with $most words and $faults faults',
  { timeout: 120_000 },
  (start) => {
    const first: World = { ...start, owner: null, file: [], said: [], told: [], gone: false }
    const from = new Map<string, [string, string] | null>([[keyOf(first), null]])
    const into = new Map<string, string[]>()
    const calm: string[] = []
    const queue = [first]
    const pathTo = (key: string): string => {
      const names: string[] = []
      for (let at = from.get(key); at; at = from.get(at[0])) names.unshift(at[1])
      return names.join(', ')
    }
    for (const world of queue) {
      const key = keyOf(world)
      try {
        laws(world)
        for (const [name, then] of stepsOf(world)) {
          const now = keyOf(then)
          const before = into.get(now)
          if (before) before.push(key)
          else into.set(now, [key])
          if (from.has(now)) continue
          from.set(now, [key, name])
          queue.push(then)
        }
      } catch (error) {
        throw new Error(`${String(error)}\n after: ${pathTo(key)}\n in: ${key}`, { cause: error })
      }
      if (isCalm(world)) calm.push(key)
    }
    const reaches = new Set(calm)
    for (const key of reaches) for (const before of into.get(key) ?? []) reaches.add(before)
    const stuck = [...from.keys()].find((key) => !reaches.has(key))
    expect(stuck === undefined ? '' : `${pathTo(stuck)}\n in: ${stuck}`).toBe('')
    expect(from.size).toBeGreaterThan(10_000)
  },
)
describe('a helper started for a chat in another window', () => {
  test('keeps out every tool its chat keeps out, uses only what its chat may, and works in its chat’s space', async () => {
    world.parent = null
    world.children.length = 0
    const { runAgent } = await helperRun()
    const said = await runAgent(
      { prompt: 'Find the herons.' },
      {
        thread: 'chat-in-window-2',
        mode: 'approve',
        without: ['edit_note'],
        only: ['read_note', 'edit_note'],
        space: 'Notes',
      },
    )
    expect(said).not.toHaveProperty('refused')
    expect(world.children[0]).toMatchObject({
      parent: 'chat-in-window-2',
      mode: 'approve',
      only: ['read_note', 'edit_note'],
      space: 'Notes',
    })
    expect((world.children[0] as { without?: string[] }).without).toContain('edit_note')
    const refused = await runAgent(
      { prompt: 'Find the herons.' },
      { thread: 'chat-in-window-2', mode: 'approve', space: 'Gone' },
    )
    expect(refused).toHaveProperty('refused')
  })
  test('and every call a chat makes tells the crate what that chat keeps out, may use and works in', async () => {
    const { crateTools } = await import('../src/chat/tools')
    invoked.length = 0
    await crateTools.call(
      LOCAL,
      'approve',
      'edit_note',
      { path: 'a.md' },
      {
        id: 't1',
        space: 'Notes',
        without: ['browser_open'],
        only: ['read_note'],
      },
    )
    expect(invoked.find((one) => one.command === 'ai_agent_call')?.args).toMatchObject({
      thread: 't1',
      space: 'Notes',
      without: ['browser_open'],
      only: ['read_note'],
    })
  })
})
describe('a turn and the failures it survives', () => {
  const words = (content: string) => ({ choices: [{ delta: { content } }] })
  const streamed = (...events: unknown[]) =>
    new Response(events.map((one) => `data: ${JSON.stringify(one)}\n\n`).join(''))
  const finished = () => streamed(words('Herons.'), { choices: [{ delta: {}, finish_reason: 'stop' }] })
  const failed = (status: number, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify({ error: { message: `refused ${String(status)}` } }), { status, headers })
  async function turn(replies: (() => Response)[], signal = new AbortController().signal) {
    const { pacing } = await import('../src/chat/request')
    const waits: number[] = []
    const sleep = pacing.sleep
    pacing.sleep = (ms) => {
      waits.push(ms)
      return ms > 10_000 ? sleep(ms) : Promise.resolve()
    }
    const asked: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('/models')) return Promise.resolve(new Response(JSON.stringify({ data: [{ id: 'llama' }] })))
      asked.push(url)
      const next = replies.shift()
      if (!next) return Promise.reject(new Error('asked once too often'))
      return Promise.resolve().then(next)
    })
    const { createApiEngine } = await import('../src/chat/engine')
    const { newThread } = await import('../src/chat/threads')
    const engine = createApiEngine({
      provider: (id) => (id === LOCAL.id ? LOCAL : null),
      tools: {
        list: () => Promise.resolve({ instructions: '', tools: [] }),
        call: () => Promise.resolve({ text: '', images: [], error: false }),
        context: () => Promise.resolve(''),
      },
    })
    const heard: { type: string; stop?: string }[] = []
    try {
      await engine.send(
        newThread('Notes', LOCAL.id, 'llama', 'auto', 'approve'),
        { text: 'Herons?', attachments: [] },
        (event) => heard.push(event),
        signal,
      )
    } finally {
      vi.unstubAllGlobals()
      pacing.sleep = sleep
    }
    return { stop: heard.at(-1)?.stop, asked: asked.length, waits }
  }
  test.each([529, 429, 503, 408, 409])('goes on after a %i that came before any of the answer', async (status) => {
    expect(await turn([() => failed(status), finished])).toMatchObject({ stop: 'end', asked: 2 })
  })
  test('goes on after a network that failed before any of the answer', async () => {
    const unreachable = () => {
      throw new TypeError('Failed to fetch')
    }
    expect(await turn([unreachable, finished])).toMatchObject({ stop: 'end', asked: 2 })
  })
  test.each([400, 401])('ends in an error at once on a %i', async (status) => {
    expect(await turn([() => failed(status), finished])).toMatchObject({ stop: 'error', asked: 1 })
  })
  test('waits as long as the provider says', async () => {
    expect(await turn([() => failed(429, { 'retry-after': '2' }), finished])).toMatchObject({ waits: [2_000] })
  })
  test('ends as stopped, at once and asking nothing more, when stopped while it waits', async () => {
    const stopper = new AbortController()
    const busy = () => {
      setTimeout(() => stopper.abort(), 50)
      return failed(429, { 'retry-after': '60' })
    }
    const ended = await turn([busy, finished], stopper.signal)
    expect(ended).toMatchObject({ stop: 'stopped', asked: 1 })
  })
  test('ends in an error, never asked again, when the answer is cut after it began', async () => {
    expect(await turn([() => streamed(words('Her')), finished])).toMatchObject({ stop: 'error', asked: 1 })
  })
})
describe('a helper that ends', () => {
  test('lets its program session go, whether it is done, failed or stopped', async () => {
    await vi.importActual<typeof import('../src/store/chat.svelte')>('../src/store/chat.svelte')
    const { helpers } = await import('../src/helpers/helpers.svelte')
    const ends: ((stop: 'end' | 'error' | 'stopped') => void)[] = []
    const roads = {
      offered: () => Promise.resolve([{ provider: LOCAL, models: [] }]),
      run: () =>
        new Promise<{ stop: 'end' | 'error' | 'stopped'; turn: null }>((done) => {
          ends.push((stop) => done({ stop, turn: null }))
        }),
    }
    const ask = {
      parent: null,
      space: 'Notes',
      prompt: 'Look',
      description: 'look',
      model: '',
      mode: 'approve' as const,
    }
    const started = await Promise.all([helpers.start(ask, roads), helpers.start(ask, roads), helpers.start(ask, roads)])
    const ids = started.map((one) => ('id' in one ? one.id : ''))
    ends[0]?.('end')
    ends[1]?.('error')
    ends[2]?.('stopped')
    await vi.waitFor(() => expect(programs.released).toEqual(expect.arrayContaining(ids)))
  })
})
describe('a request to an AI provider', () => {
  test('leaves through providerFetch, and nothing in the module calls fetch itself', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const source = join(import.meta.dirname, '../src')
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return files(path)
        return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
      })
    const bare = files(source).filter((path) => /(?<![\w.])fetch\(/.test(readFileSync(path, 'utf8')))
    expect(bare).toEqual([])
    const { request } = await import('../src/chat/request')
    providerFetched.length = 0
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}')))
    try {
      const signed = LOCAL as Parameters<typeof request>[0]
      await request(signed, 'http://x/v1/chat/completions', { body: '{}' }, new AbortController().signal)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(providerFetched).toEqual(['http://x/v1/chat/completions'])
  })
})
describe('the reader’s standing instructions', () => {
  test('are kept through the keptInstructions door, said under their own line, and nothing once cleared', async () => {
    const { keptInstructions } = await import('../src/api')
    const { instructionsKept, standingInstructions } = await keptInstructions()
    instructionsKept.set('Keep explanations short and concise.')
    expect(standingInstructions()).toBe("The reader's standing instructions:\nKeep explanations short and concise.")
    instructionsKept.set('')
    expect(instructionsKept.text).toBe('')
    expect(standingInstructions()).toBe('')
  })
})
describe('an answer to a question an agent asked', () => {
  test('says whether it went through, and hands Always to the owner of the question with the answer', async () => {
    const { crateAnswers } = await import('../src/late')
    invoked.length = 0
    expect(await crateAnswers.answer('q1', true, true)).toBe(true)
    expect(invoked.filter((one) => one.command === 'agents_answer').map((one) => one.args)).toEqual([
      { id: 'q1', allow: true, always: 'thread' },
    ])
    expect(await crateAnswers.answer('q-gone', true)).toBe(false)
    expect(await crateAnswers.answer('ask_1', true)).toBe(false)
    expect(await crateAnswers.answer('ask_1', false)).toBe(true)
  })
})
