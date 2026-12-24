import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import {
  counted,
  groupsIn,
  keysCounted,
  lands,
  NEVER,
  next,
  type Owed,
  putsBack,
  type Row,
  rowIn,
  sets,
  settles,
} from '../src/row'
import type { Older } from '../src/api'

type Texts = Readonly<Record<string, string>>
type Step = Texts | 'look' | 'start' | 'record'
type By = 0 | 1
type Held = Readonly<Record<string, string | null>>
type Set = readonly [name: string, text: string | null, by: By]
interface Page {
  step: number
  looked: Readonly<Record<string, Row>>
  view: Held
  owed: Readonly<Record<string, Owed>>
  whole: readonly string[]
  out: readonly Set[]
  news: readonly Set[]
}
interface World {
  pages: readonly [Page, Page]
  arrived: readonly Set[]
  table: Readonly<Record<string, Row>>
  told: readonly Texts[]
}
interface Plan {
  steps: readonly [readonly Step[], readonly Step[]]
  after?: number
}
const EMPTY: Page = { step: 0, looked: {}, view: {}, owed: {}, whole: [], out: [], news: [] }
const namesIn = (held: Held) => Object.keys(held).filter((name) => held[name] !== null)
const from = (held: Held) => (name: string) => held[name] ?? null
const swapped = (world: World, by: By, page: Page, more: Partial<World> = {}): World => ({
  ...world,
  pages: by ? [world.pages[0], page] : [page, world.pages[1]],
  ...more,
})
function put(page: Page, by: By, said: ReturnType<typeof sets>): Page {
  return {
    ...page,
    view: { ...page.view, ...Object.fromEntries(said) },
    out: [...page.out, ...said.map(([name, text]): Set => [name, text, by])],
  }
}
function arrives(world: World, by: By, { steps }: Plan): World | null {
  const [one, ...out] = world.pages[by].out
  if (!one) return null
  const [first, second] = world.pages.map((page, at): Page => {
    const sent = at === by ? { ...page, out } : page
    const over = !sent.out.length && page.step === steps[at as By].length
    return over ? { ...EMPTY, step: page.step } : { ...sent, news: [...page.news, one] }
  })
  return first && second ? { ...world, pages: [first, second], arrived: [...world.arrived, one] } : null
}
function heard(page: Page, by: By, count: number): Page {
  let { view } = page
  for (const [at, [name, text]] of page.news.slice(0, count).entries())
    if (![...page.news.slice(at), ...page.out].some((other) => other[0] === name && other[2] === by))
      view = { ...view, [name]: text }
  return { ...page, view, news: page.news.slice(count) }
}
function steps(world: World, by: By, { steps, after }: Plan, count: number): World | null {
  const page = heard(world.pages[by], by, count)
  const step = steps[by][page.step]
  if (!step || (by === 1 && after !== undefined && world.pages[0].step < after)) return null
  const on = { ...page, step: page.step + 1 }
  if (step === 'look') return swapped(world, by, { ...on, looked: world.table })
  if (step === 'start') {
    const view = Object.fromEntries(world.arrived) as Held
    const looked = new Map(Object.entries(page.looked))
    const made = put({ ...on, view, news: [] }, by, putsBack(namesIn(view), from(view), looked))
    const found = keysCounted(namesIn(made.view)).map((key) => [key, rowIn(from(made.view), key)] as const)
    const ahead = found.filter(([key, row]) => row.at > (looked.get(key) ?? NEVER).at)
    const owed = Object.fromEntries(ahead.map(([key, row]): [string, Owed] => [key, { row, whence: 'found' }]))
    return swapped(world, by, { ...made, owed, whole: groupsIn(namesIn(made.view)) })
  }
  if (step !== 'record') {
    const rows = next(from(page.view), new Map(Object.entries(step)))
    const group = `${by}-${page.step}`
    const said = [...rows].map(([key, row]): [string, Owed] => [key, { row, whence: 'said' }])
    return swapped(world, by, {
      ...put(on, by, sets(rows, group)),
      owed: { ...page.owed, ...Object.fromEntries(said) },
      whole: rows.size > 1 ? [...page.whole, group] : page.whole,
    })
  }
  if (page.out.length) return null
  let made: Page = { ...on, owed: {}, whole: [] }
  const table = { ...world.table }
  const told: Record<string, string> = {}
  for (const [key, mine] of Object.entries(page.owed)) {
    const row = lands(mine, table[key] ?? NEVER)
    table[key] = row
    told[key] = row.text ?? ''
    if (row.at > rowIn(from(made.view), key).at) made = put(made, by, counted(key, row))
  }
  for (const group of page.whole) made = put(made, by, settles(group))
  return swapped(world, by, made, { table, told: [...world.told, told] })
}
function start({ arrived, table }: World, landed: number): (key: string) => string {
  const disk = Object.fromEntries(arrived.slice(0, landed)) as Held
  const back = putsBack(namesIn(disk), from(disk), new Map(Object.entries(table)))
  const held = { ...disk, ...Object.fromEntries(back) }
  return (key) => held[key] ?? ''
}
function everyOrder(plan: Plan, wrong: (at: (key: string) => string, world: World) => boolean) {
  const first: World = { pages: [EMPTY, EMPTY], arrived: [], table: {}, told: [] }
  const seen = new Set([JSON.stringify(first)])
  const todo = [first]
  let stops = 0
  for (let world = todo.pop(); world; world = todo.pop()) {
    for (let landed = 0; landed <= world.arrived.length; landed++) {
      stops++
      if (wrong(start(world, landed), world)) return { stops, wrong: { landed, world } }
    }
    for (const by of [0, 1] as const)
      for (const one of [
        arrives(world, by, plan),
        ...Array.from({ length: world.pages[by].news.length + 1 }, (_, count) => steps(world, by, plan, count)),
      ]) {
        const said = one && JSON.stringify(one)
        if (!said || seen.has(said)) continue
        seen.add(said)
        todo.push(one)
      }
  }
  return { stops, wrong: null }
}
test.each<[string, Plan]>([
  [
    'each its own key',
    {
      steps: [
        [{ x: '1' }, 'record', { x: '2' }, 'record'],
        [{ y: '1' }, 'record'],
      ],
    },
  ],
  [
    'both the same key in turn',
    {
      steps: [
        [{ x: '1' }, { x: '2' }, 'record'],
        [{ x: '3' }, 'record', { x: '4' }],
      ],
      after: 3,
    },
  ],
  [
    'one while the other starts',
    {
      steps: [
        [{ x: '1' }, { x: '2' }, 'record'],
        ['look', 'start', 'record'],
      ],
    },
  ],
  [
    'one key and then two at once',
    {
      steps: [
        [{ x: '1' }, 'record'],
        [{ x: '2', y: '2' }, 'record'],
      ],
      after: 2,
    },
  ],
])('what two windows were told is recorded is there after a stop at any moment: %s', (_name, plan) => {
  const { stops, wrong } = everyOrder(plan, (at, { told }) =>
    told.some((one) => Object.entries(one).some(([key, text]) => at(key) < text)),
  )
  expect(wrong).toBeNull()
  expect(stops).toBeGreaterThan(200)
})
test.each<[string, Plan]>([
  ['by one window, twice', { steps: [[{ x: '1', y: '1' }, 'record', { x: '2', y: '2' }], []] }],
  [
    'by one window while the other starts',
    {
      steps: [[{ x: '1', y: '1' }], ['look', 'start', { x: '2', y: '2' }]],
    },
  ],
  ['by two windows at once', { steps: [[{ x: '1', y: '1' }, 'record'], [{ x: '2', y: '2' }]] }],
  [
    'by two windows in turn',
    {
      steps: [
        [{ x: '1', y: '1' }, 'record'],
        [{ x: '2', y: '2' }, 'record'],
      ],
      after: 2,
    },
  ],
])('two keys written together are there together after a stop at any moment: %s', (_name, plan) => {
  const { stops, wrong } = everyOrder(plan, (at) => at('x') !== at('y'))
  expect(wrong).toBeNull()
  expect(stops).toBeGreaterThan(20)
})
async function started() {
  vi.resetModules()
  const { recorded, storage, takeBack, whenRefused } = await import('../src/api')
  const refused = vi.fn()
  whenRefused(refused)
  return {
    recorded,
    storage,
    refused,
    start: (older: Promise<Older | null> = Promise.resolve(null)) => takeBack(older),
  }
}
test('a start puts back what the browser forgot, keeps what it knows better, and records that', async () => {
  const before = await started()
  before.storage.setItem('orden:font', 'Lato')
  before.storage.setItem('orden:size', '12')
  before.storage.setItem('orden:old', 'here')
  before.storage.removeItem('orden:old')
  await before.recorded()
  const held = Object.fromEntries(Object.entries(localStorage))
  localStorage.clear()

  const after = await started()
  await after.start()
  expect(Object.fromEntries(Object.entries(localStorage))).toEqual(held)
  expect(after.storage.getItem('orden:font')).toBe('Lato')
  expect(after.storage.getItem('orden:old')).toBeNull()

  const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new Error('no table')
  })
  after.storage.setItem('orden:font', 'Inter')
  await expect(after.recorded()).rejects.toThrow('no table')
  expect(after.refused).toHaveBeenCalled()
  open.mockRestore()
  const later = await started()
  await later.start()
  expect(later.storage.getItem('orden:font')).toBe('Inter')
  await later.recorded()
  localStorage.clear()
  await (await started()).start()
  expect(localStorage.getItem('orden:font')).toBe('Inter')
})
test('without its table the app starts with what the browser holds, says so, and gives no receipt', async () => {
  localStorage.setItem('orden:font', 'Lato')
  const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new Error('no table')
  })
  const { recorded, storage, refused, start } = await started()
  await expect(start()).rejects.toThrow('no table')
  expect(storage.getItem('orden:font')).toBe('Lato')
  expect(refused).toHaveBeenCalled()
  storage.setItem('orden:font', 'Inter')
  await expect(recorded()).rejects.toThrow('no table')
  open.mockRestore()
  await expect(recorded()).resolves.toBeDefined()
})
test('an older version left a copy: it is taken for what this version never wrote', async () => {
  const { recorded, storage } = await started()
  storage.setItem('orden:size', '14')
  await recorded()
  localStorage.setItem('orden:font', 'Lato')
  localStorage.setItem('orden:gone', 'still')
  const { takeBack } = await import('../src/api')
  await takeBack(Promise.resolve({ values: { 'orden:font': 'Inter', 'orden:size': '12' }, gone: ['orden:gone'] }))
  expect(['orden:font', 'orden:size', 'orden:gone'].map((key) => localStorage.getItem(key))).toEqual([
    'Inter',
    '14',
    null,
  ])
})
test('a copy that was taken once never wins over what was recorded since', async () => {
  const older = Promise.resolve({ values: { 'orden:font': 'older' }, gone: [] })
  const before = await started()
  await before.start(older)
  before.storage.setItem('orden:font', 'newer')
  await before.recorded()
  localStorage.clear()
  localStorage.setItem('orden:font', 'before')
  const after = await started()
  await after.start(older)
  await after.recorded()
  localStorage.clear()
  const later = await started()
  await later.start()
  expect(later.storage.getItem('orden:font')).toBe('newer')
})
test('a start that cannot put everything back says so and leaves the older copy', async () => {
  const before = await started()
  before.storage.setItem('orden:font', 'Lato')
  await before.recorded()
  localStorage.clear()
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('full')
  })
  const after = await started()
  await expect(after.start()).rejects.toThrow('full')
  expect(after.refused).toHaveBeenCalled()
  full.mockRestore()
})
test('two keys another window is writing stay one until the table has them', async () => {
  const rows = ['orden:font', 'orden:size'].map((key) => [key, { text: 'both', at: 90 }])
  localStorage.setItem('orden-together:other', JSON.stringify(rows))
  const { recorded, storage, start } = await started()
  await start()
  expect(['orden:font', 'orden:size'].map(storage.getItem)).toEqual(['both', 'both'])
  expect(localStorage.getItem('orden-together:other')).not.toBeNull()
  await recorded()
  expect(localStorage.getItem('orden-together:other')).toBeNull()
})
test.each([
  ['get', 'refused'],
  ['put', 'told'],
  ['complete', 'told'],
] as const)(
  'when the time for an answer ends at the %s, the answer is %s, as the table has it',
  async (moment, said) => {
    const { recorded, storage } = await started()
    const late = new AbortController()
    const ends = <Heard extends EventTarget>(at: Heard, name: string): Heard => {
      at.addEventListener(name, () => late.abort(new Error('late')))
      return at
    }
    const spies = [vi.spyOn(AbortSignal, 'timeout').mockReturnValue(late.signal)] as { mockRestore: () => void }[]
    if (moment === 'complete') {
      const begin = Reflect.get(IDBDatabase.prototype, 'transaction')
      spies.push(
        vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...given) {
          return ends(begin.apply(this, given), moment)
        }),
      )
    } else {
      const ask = Reflect.get(IDBObjectStore.prototype, moment) as (one: unknown) => IDBRequest
      spies.push(
        vi.spyOn(IDBObjectStore.prototype, moment).mockImplementation(function (this: IDBObjectStore, one: unknown) {
          return ends(ask.call(this, one), 'success')
        }),
      )
    }
    storage.setItem(`orden:${moment}`, 'Lato')
    const answer = await recorded().then(
      () => 'told',
      () => 'refused',
    )
    for (const spy of spies) spy.mockRestore()
    localStorage.clear()
    const after = await started()
    await after.start()
    expect([late.signal.aborted, answer, after.storage.getItem(`orden:${moment}`)]).toEqual([
      true,
      said,
      said === 'told' ? 'Lato' : null,
    ])
  },
)
