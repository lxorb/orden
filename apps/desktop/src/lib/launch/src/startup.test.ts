import { beforeEach, describe, expect, test, vi } from 'vitest'

const ticks: string[] = []
vi.useFakeTimers()
vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
  setTimeout(() => {
    ticks.push('frame')
    run()
  }, 0)
  return 0
})
vi.stubGlobal('requestIdleCallback', (run: () => void) => {
  setTimeout(() => {
    ticks.push('idle')
    run()
  }, 0)
  return 0
})
const { startup } = await import('./startup.svelte')
const settle = () => vi.runAllTimersAsync()
async function painted() {
  const shown = startup.shown()
  await settle()
  await shown
}
beforeEach(() => {
  startup.reset()
  ticks.length = 0
})
describe('before the first paint', () => {
  test('nothing has had its turn', () => {
    expect(startup.reached('index')).toBe(false)
    expect(startup.reached('rooms')).toBe(false)
  })
  test('a stage asking for its turn waits', async () => {
    let taken = false
    void startup.turn('index').then(() => (taken = true))
    await settle()
    expect(taken).toBe(false)
    expect(ticks).toEqual([])
  })
})
describe('once what is on screen is painted', () => {
  test('the frame comes before any turn does', async () => {
    const order: string[] = []
    void startup.turn('index').then(() => order.push('index'))
    void startup.shown().then(() => order.push('shown'))
    await settle()
    expect(order).toEqual(['shown', 'index'])
    expect(ticks.slice(0, 2)).toEqual(['frame', 'frame'])
  })
  test('the turns come in the order the app says they do', async () => {
    const order: string[] = []
    for (const stage of ['right', 'left', 'doors', 'rooms', 'icons', 'search', 'index'] as const) {
      void startup.turn(stage).then(() => order.push(stage))
    }
    await painted()
    expect(order).toEqual(['index', 'search', 'icons', 'rooms', 'doors', 'left', 'right'])
  })
  test('each turn waits for an idle callback of its own', async () => {
    await painted()
    expect(ticks).toEqual(['frame', 'frame', ...Array<string>(7).fill('idle')])
  })
  test('a stage nobody waits for does not hold up the ones after it', async () => {
    let rooms = false
    void startup.turn('rooms').then(() => (rooms = true))
    await painted()
    expect(rooms).toBe(true)
  })
  test('nothing is fetched ahead before what was asked for stands or has failed', async () => {
    let fail = (): void => undefined
    startup.asks([Promise.resolve(), new Promise((_, no) => (fail = () => no(new Error('gone'))))])
    await painted()
    expect(startup.reached('rooms')).toBe(true)
    expect(startup.reached('doors')).toBe(false)
    fail()
    await settle()
    expect(startup.reached('right')).toBe(true)
  })
  test('says which turns have come', async () => {
    await painted()
    expect(startup.reached('index')).toBe(true)
    expect(startup.reached('rooms')).toBe(true)
  })
})
describe('long after the launch', () => {
  test('a turn that has passed waits for the next frame and no longer', async () => {
    await painted()
    ticks.length = 0
    let taken = false
    void startup.turn('icons').then(() => (taken = true))
    await settle()
    expect(taken).toBe(true)
    expect(ticks).toEqual(['frame', 'frame'])
  })
  test('a second paint does not run the queue again', async () => {
    await painted()
    const after = ticks.length
    await painted()
    expect(ticks.filter((one) => one === 'idle')).toHaveLength(7)
    expect(ticks.length).toBe(after + 2)
  })
})
