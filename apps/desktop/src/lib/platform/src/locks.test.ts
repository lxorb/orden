import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'
import {
  ifFree,
  inTurn,
  locksHere,
  next,
  TURN_HUNG_AFTER,
  type TurnEvent,
  type TurnState,
  Unanswered,
  WAITING,
  whileWaiting,
} from './locks'

interface Holding {
  window: number
  lost: (error: Error) => void
}
function browser(late = 0, tells = true) {
  const held = new Map<string, Holding>()
  const waiting: { name: string; grant: () => void }[] = []
  const serve = () => {
    for (const one of [...waiting]) {
      if (held.has(one.name)) continue
      waiting.splice(waiting.indexOf(one), 1)
      one.grant()
    }
  }
  const as = (window: number) =>
    ({
      request: async (name: string, ...rest: unknown[]): Promise<unknown> => {
        const run = rest.at(-1) as (lock: Lock | null) => unknown
        const options = (rest.length > 1 ? rest[0] : {}) as LockOptions
        if (late) await new Promise((later) => setTimeout(later, late))
        if (options.ifAvailable && held.has(name)) return run(null)
        return new Promise<unknown>((resolve, reject) => {
          const grant = () => {
            const mine: Holding = { window, lost: reject }
            held.set(name, mine)
            Promise.resolve(run({ name, mode: 'exclusive' }))
              .then(resolve, reject)
              .finally(() => {
                if (held.get(name) !== mine) return
                held.delete(name)
                serve()
              })
          }
          if (options.steal) {
            if (tells) held.get(name)?.lost(new DOMException('stolen', 'AbortError'))
            held.delete(name)
            grant()
            return
          }
          waiting.push({ name, grant })
          serve()
        })
      },
      query: () =>
        Promise.resolve({
          held: [...held].map(([name, one]) => ({ name, clientId: String(one.window) })),
          pending: [],
        }),
    }) as unknown as LockManager
  return { as }
}
let opening = 0
const lines: Line[] = []
class Line {
  onmessage: ((event: { data: unknown }) => void) | null = null
  stuck = false
  constructor() {
    lines[opening] = this
  }
  postMessage(data: unknown) {
    if (this.stuck) return
    for (const one of lines) if (one !== this) setTimeout(() => one.stuck || one.onmessage?.({ data }), 0)
  }
}
const realLocks = globalThis.navigator.locks
const using = (locks: LockManager | undefined) => vi.stubGlobal('navigator', { locks })
const windows: (typeof inTurn)[] = []
beforeAll(async () => {
  vi.stubGlobal('BroadcastChannel', Line)
  using(fakeLocks())
  for (opening = 0; opening < 2; opening += 1) {
    vi.resetModules()
    const { inTurn: turns } = await import('./locks')
    await turns(
      () => 'orden:open',
      () => Promise.resolve(),
    )
    windows.push(turns)
  }
})
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())
afterAll(() => vi.unstubAllGlobals())

const EVENTS: readonly TurnEvent[] = ['granted', 'lockless', 'refused', 'lost', 'write', 'wrote', 'limit', 'done']
const holds = (state: TurnState) => state.at === 'running' && state.stand === 'held'
const starts = (event: TurnEvent) => event === 'granted' || event === 'lockless'
const running = (state: TurnState) => (state.at === 'running' ? state : null)

test('whatever the order of events, a turn is granted once, writes only while it stands, and always ends', () => {
  let seen = 0
  const walk = (state: TurnState, past: readonly TurnEvent[]) => {
    seen += 1
    const ended = next(next(state, 'limit'), 'limit')
    expect(ended.at, past.join(' ')).toBe(state.at === 'waiting' ? 'waiting' : 'over')
    if (past.length === 7) return
    for (const event of EVENTS) {
      if (event === 'wrote' && !running(state)?.writes) continue
      const after = next(state, event)
      const how = [...past, event].join(' ')
      if (holds(after) && !holds(state)) expect([state, event], how).toEqual([WAITING, 'granted'])
      if (event === 'write' && after !== state) expect(['held', 'lockless'], how).toContain(running(state)?.stand)
      if (running(after)?.stand === 'lockless') expect([...past, event].find(starts), how).toBe('lockless')
      if (state.at === 'over') expect(after, how).toBe(state)
      if (after !== state) walk(after, [...past, event])
    }
  }
  walk(WAITING, [])
  expect(seen).toBeGreaterThan(200)
})

type Step = 'asks' | 'goes on' | 'falls silent'
const STEPS: readonly (readonly [Step, number])[] = [
  ['asks', 0],
  ['asks', 1],
  ['goes on', 0],
  ['goes on', 1],
  ['falls silent', 0],
  ['falls silent', 1],
]
const TIME = [17_000, 31_000]
type Order = readonly (readonly [Step, number] | number)[]
function orders(length: number): Order[] {
  const out: Order[] = []
  const grow = (order: Order) => {
    if (order.length === length) return void out.push(order)
    for (const step of STEPS) {
      if (order.includes(step)) continue
      const asked = order.includes(step[1] ? (STEPS[1] ?? 0) : (STEPS[0] ?? 0))
      if (step[0] === 'asks' ? step[1] === 1 && !order.includes(STEPS[0] ?? 0) : !asked) continue
      grow([...order, step])
    }
    if (order.length) for (const time of TIME) grow([...order, time])
  }
  grow([])
  return out
}
async function played(order: Order, locks: ((window: number) => LockManager) | null, hangs: string, dies: boolean) {
  const how = `${JSON.stringify(order)} ${hangs} ${dies ? 'then the first never answers' : ''}`
  for (const line of lines) line.stuck = false
  let disk: readonly string[] = []
  const said: unknown[] = []
  const open: (() => void)[] = []
  const gates = [0, 1].map((at) => new Promise<void>((done) => (open[at] = done)))
  const asked = [false, false]
  const act = (window: number) => using(locks?.(window))
  const ask = (window: number) => {
    asked[window] = true
    const word = 'ab'[window] ?? ''
    void windows[window]?.(
      () => 'orden:file:one',
      async (turn) => {
        const was = disk
        if (hangs !== 'writing') await gates[window]
        await turn.write(async () => {
          disk = [...was, word]
          if (hangs === 'writing') await gates[window]
        })
      },
      3_000,
      hangs === 'waiting' ? undefined : TURN_HUNG_AFTER,
    ).then(
      () => (said[window] = 'done'),
      (error: unknown) => (said[window] = (error as Error).name),
    )
  }
  for (const step of order) {
    if (typeof step === 'number') await vi.advanceTimersByTimeAsync(step)
    else {
      const [what, window] = step
      act(window)
      const line = lines[window]
      if (what === 'asks') ask(window)
      else if (what === 'goes on') open[window]?.()
      else if (line) line.stuck = true
      await vi.advanceTimersByTimeAsync(10)
    }
  }
  act(1)
  open[1]?.()
  if (dies) {
    await vi.advanceTimersByTimeAsync(60_000)
    const silent = lines.some((line) => line.stuck)
    const waits = hangs === 'waiting' && locks !== null && !silent && !order.some((step) => step === STEPS[2])
    if (asked[1]) expect(said[1] === undefined, how).toBe(waits)
    await vi.advanceTimersByTimeAsync(400_000)
    if (hangs !== 'waiting') expect(said[0], how).toBeDefined()
    const words = disk
    const first = said[0]
    open[0]?.()
    await vi.advanceTimersByTimeAsync(400_000)
    if (first === Unanswered.name) expect([disk, said[0]], how).toEqual([words, first])
  } else {
    act(0)
    open[0]?.()
    await vi.advanceTimersByTimeAsync(400_000)
    if (hangs !== 'writing' && locks) {
      const words = asked.flatMap((one, at) => (one && said[at] === 'done' ? ['ab'[at]] : []))
      expect([...disk].sort(), how).toEqual(words)
    }
  }
  expect(said.length, how).toBe(asked.filter(Boolean).length)
  expect(vi.getTimerCount(), how).toBe(0)
}
test.each(
  ['reading', 'writing', 'waiting'].flatMap((hangs) =>
    [false, true].flatMap((dies) =>
      ['told of', 'not told of', 'without'].map(
        (locks) => [locks, hangs, dies ? 'dies' : 'goes on in the end', dies] as const,
      ),
    ),
  ),
)(
  'two windows, a lost lock %s, whatever the order they ask, stop while %s and go on in, and the first %s',
  async (locks, hangs, _, dies) => {
    for (const order of orders(5))
      await played(order, locks === 'without' ? null : browser(0, locks === 'told of').as, hangs, dies)
  },
)
test.each([
  ['the real locks', () => realLocks],
  ['the stand-in locks', fakeLocks],
] as const)(
  'with %s, a writer whose reading takes longer than its limit gets a longer one and keeps every word',
  async (_, locks) => {
    using(locks())
    let disk: readonly string[] = []
    const writer = (word: string) =>
      inTurn(
        () => 'orden:file:slow',
        async (turn) => {
          const was = disk
          await new Promise((later) => setTimeout(later, 70_000))
          await turn.write(() => (disk = [...was, word]))
        },
        3_000,
        TURN_HUNG_AFTER,
      )
    const all = Promise.all(['a', 'b'].map(writer))
    await vi.advanceTimersByTimeAsync(1_000_000)
    await all
    expect([...disk].sort()).toEqual(['a', 'b'])
  },
)
test('a window whose locks are slow waits for them', async () => {
  const slow = browser(5_000).as(2)
  void slow.request('orden:lead', () => new Promise(() => undefined))
  await vi.advanceTimersByTimeAsync(10_000)
  const asked = ifFree(slow, 'orden:lead', () => Promise.resolve())
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await asked).toBe('taken')
})
test('while the locks do not answer the window shows that it waits, until they do', async () => {
  const shown: string[] = []
  whileWaiting((until) => {
    shown.push('waits')
    void until.then(() => shown.push('done'))
  })
  void locksHere(browser(5_000).as(3))
  void locksHere(browser(30_000).as(4))
  await vi.advanceTimersByTimeAsync(9_000)
  expect(shown).toEqual([])
  await vi.advanceTimersByTimeAsync(20_000)
  expect(shown).toEqual(['waits'])
  await vi.advanceTimersByTimeAsync(2_000)
  expect(shown).toEqual(['waits', 'done'])
})
test.each([
  ['are refused', () => Promise.reject(new DOMException('no', 'SecurityError'))],
  [
    'throw',
    () => {
      throw new DOMException('no', 'SecurityError')
    },
  ],
])('a window whose locks %s goes on without them', async (_, request) => {
  expect(await locksHere({ request } as unknown as LockManager)).toBeUndefined()
})
