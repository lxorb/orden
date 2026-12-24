import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

interface Heard {
  on: string | null
  event: string
  then: (event: { payload: unknown }) => void
}
const world = vi.hoisted(() => ({
  here: 'main',
  listeners: [] as Heard[],
  ran: [] as string[],
  links: [] as string[],
  claims: true,
  hangs: false,
  ends: [] as AbortSignal[],
  results: [] as { id: number; result: unknown }[],
  steps: [] as string[],
}))
function sendTo(label: string, event: string, payload: unknown) {
  for (const one of world.listeners) {
    if (one.event === event && (one.on === null || one.on === label)) one.then({ payload })
  }
}
vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, then: Heard['then']) => {
    world.listeners.push({ on: null, event, then })
    return Promise.resolve(() => undefined)
  },
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => {
    const on = world.here
    return {
      label: on,
      listen: (event: string, then: Heard['then']) => {
        world.listeners.push({ on, event, then })
        world.steps.push(`listen ${event}`)
        return Promise.resolve(() => undefined)
      },
    }
  },
}))
vi.mock('../../platform/src/tauri', () => ({
  isNative: true,
  isDesktop: true,
  invoke: (command: string, args?: { id: number; result: unknown }) => {
    if (command === 'automation_result' && args) world.results.push(args)
    world.steps.push(command)
    if (command === 'take_startup_uris')
      return Promise.resolve(world.links.length ? { id: 1, what: world.links.shift() } : null)
    return Promise.resolve(command === 'automation_claim' ? world.claims : [])
  },
  openExternal: () => Promise.resolve(),
}))
vi.mock('../../ui-kit/src/busy.svelte', () => ({ busy: { failed: () => undefined } }))
vi.mock('../../platform/src/log', () => ({ log: () => undefined }))
vi.mock('./verbs', () => ({
  dispatch: (verb: string, _args: unknown, _rest: unknown, _road: unknown, _caller: unknown, over: AbortSignal) => {
    world.ran.push(verb)
    world.ends.push(over)
    if (world.hangs) return new Promise(() => undefined)
    return Promise.resolve({ ok: true, value: {} })
  },
  isVerb: () => true,
  linkHearsFrom: () => false,
  verbForAction: (action: string) => action,
}))
async function openWindow(label: string) {
  world.here = label
  vi.resetModules()
  const { startAutomation } = await import('./start')
  await startAutomation()
}
describe('with two windows open', () => {
  beforeEach(async () => {
    Object.assign(world, { listeners: [], ran: [], claims: true, hangs: false })
    Object.assign(world, { ends: [], results: [], steps: [] })
    await openWindow('main')
    await openWindow('orden-2')
  })
  test('a request of the endpoint runs once, in the window it was sent to', async () => {
    sendTo('main', 'orden://automation', { id: 1, verb: 'run_terminal' })
    await vi.waitFor(() => expect(world.ran).toEqual(['run_terminal']))
  })
  test('one the crate has given up on and asked of another does not run', async () => {
    world.claims = false
    sendTo('main', 'orden://automation', { id: 1, verb: 'run_terminal' })
    await new Promise((settled) => setTimeout(settled, 0))
    expect([world.ran, world.results]).toEqual([[], []])
  })
  describe('with a verb that hangs', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      world.hangs = true
    })
    afterEach(() => vi.useRealTimers())
    test('it is told when to stop working, a moment before the endpoint stops waiting', async () => {
      sendTo('main', 'orden://automation', { id: 1, verb: 'append_note', within_ms: 25_000 })
      await vi.advanceTimersByTimeAsync(23_900)
      const over = world.ends[0]
      expect(over?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(200)
      expect(over?.aborted).toBe(true)
    })
    test('it is answered for, in words, when the time is up', async () => {
      sendTo('main', 'orden://automation', { id: 7, verb: 'sync.now', within_ms: 25_000 })
      await vi.advanceTimersByTimeAsync(24_900)
      expect(world.results).toEqual([])
      await vi.advanceTimersByTimeAsync(200)
      expect(world.results).toEqual([{ id: 7, result: expect.objectContaining({ ok: false, code: 'timeout' }) }])
    })
  })
  test('a stop ends the calls it concerns from the moment they came, and never the reader’s own', async () => {
    const of = (agent: string | null, thread?: string) => ({
      verb: 'run_terminal',
      thread,
      agent: agent && { id: agent, name: agent, scopes: [] },
    })
    const sent = [of('claude', 'one'), of('claude', 'two'), of('codex'), of(null)]
    const ended = async (event: Record<string, unknown>) => {
      world.ends = []
      sent.forEach((one, id) => sendTo('main', 'orden://automation', { id, ...one }))
      sendTo('main', 'orden://agent', event)
      await vi.waitFor(() => expect(world.ends).toHaveLength(sent.length))
      return world.ends.map((over) => over.aborted)
    }
    world.hangs = true
    expect(await ended({ kind: 'ended', thread: 'one' })).toEqual([true, false, false, false])
    expect(await ended({ kind: 'paused', agent: 'claude' })).toEqual([true, true, false, false])
    expect(await ended({ kind: 'stopped', closed: false })).toEqual([true, true, true, false])
  })
  test('a window hears links, says it listens, and only then takes the links that waited', async () => {
    world.steps = []
    await openWindow('orden-3')
    const linked = ['listen orden://open-url', 'automation_listening', 'take_startup_uris']
    expect(world.steps.filter((step) => linked.includes(step))).toEqual(linked)
  })
  test('a link runs once, in the window it was sent to', async () => {
    world.links = ['orden://new?title=x']
    sendTo('main', 'orden://open-url', null)
    await vi.waitFor(() => expect(world.ran).toEqual(['new']))
  })
})
