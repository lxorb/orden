import { flushSync, mount, unmount } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import type { NoteGraph } from '../../graph/src/api'
import { SpaceGraphSettings } from '../../space-kept/src/api'

const drawn = vi.hoisted(() => [] as { tint: number[]; shown: number[]; x: Float64Array }[])
vi.mock('../../graph-drawing/src/api', () => ({
  paint: (_context: unknown, { tint, shown, x }: { tint: Int8Array; shown: Uint8Array; x: Float64Array }) =>
    void drawn.push({ tint: [...tint], shown: [...shown], x }),
}))
vi.mock('../../workspace/src/api', () => ({
  howFor: vi.fn(),
  tabAsk: vi.fn(),
  workspace: {
    activeSpace: null,
    files: [],
    graphSettings: {
      here: {
        ...new SpaceGraphSettings(() => null).here,
        filter: '-tag:gone',
        groups: [{ query: 'tag:work', colour: 2 }],
      },
    },
  },
}))
const { default: Graph } = await (await import('./api')).loadGraph()
const tagged = (...tags: string[]): NoteGraph => ({
  nodes: [{ id: 'Plan.md', name: 'Plan', path: 'Plan.md', degree: 0, tags }],
  edges: [],
})
test('a note whose tags change is coloured and filtered by the new ones, with no link changed', async () => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect: vi.fn() } as never)
  const given = new SvelteMap([['graph', tagged()]])
  const props = {
    whole: true,
    get graph() {
      return given.get('graph') ?? tagged()
    },
  }
  const app = mount(Graph, { target: document.body, props })
  const last = async () => {
    flushSync()
    await elapse(10_000)
    return drawn.at(-1)
  }
  expect(await last()).toMatchObject({ tint: [-1], shown: [1] })
  given.set('graph', tagged('work'))
  expect(await last()).toMatchObject({ tint: [1], shown: [1] })
  given.set('graph', tagged('gone'))
  expect(await last()).toMatchObject({ tint: [-1], shown: [0] })
  await unmount(app)
  vi.restoreAllMocks()
  vi.useRealTimers()
})
test('a new size of the graph is drawn in the task that gives the canvas its size (lxorb/orden-issues#3431)', async () => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    clearRect: vi.fn(),
    setTransform: vi.fn(),
  } as never)
  const watchers: (() => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
      constructor(heard: () => void) {
        watchers.push(heard)
      }
    },
  )
  const app = mount(Graph, { target: document.body, props: { whole: true, graph: tagged() } })
  flushSync()
  await elapse(10_000)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 200))
  drawn.length = 0
  for (const heard of watchers) heard()
  expect(document.querySelector('canvas')?.width).toBe(300)
  expect(drawn).toHaveLength(1)
  await unmount(app)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
test('a graph opened again in the same space lies as it was left, and another space has its own', async () => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect: vi.fn() } as never)
  const opened = async (space: string, moved?: number) => {
    const app = mount(Graph, { target: document.body, props: { whole: true, space, graph: tagged() } })
    flushSync()
    await elapse(10_000)
    const x = drawn.at(-1)?.x ?? new Float64Array()
    const at = [...x]
    if (moved !== undefined) x.fill(moved)
    await unmount(app)
    return at
  }
  await opened('/one', 123)
  expect(await opened('/one')).toEqual([123])
  expect(await opened('/two')).not.toEqual([123])
  vi.restoreAllMocks()
  vi.useRealTimers()
})
