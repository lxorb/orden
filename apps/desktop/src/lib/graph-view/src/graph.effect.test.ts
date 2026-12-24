import { flushSync, mount, unmount } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import type { NoteGraph } from '../../graph/src/api'
import { SpaceGraphSettings } from '../../space-kept/src/api'

const drawn = vi.hoisted(() => [] as { tint: number[]; shown: number[] }[])
vi.mock('../../graph-drawing/src/api', async (original) => ({
  ...(await original<typeof import('../../graph-drawing/src/api')>()),
  paint: (_context: unknown, { tint, shown }: { tint: Int8Array; shown: Uint8Array }) =>
    void drawn.push({ tint: [...tint], shown: [...shown] }),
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
  expect(await last()).toEqual({ tint: [-1], shown: [1] })
  given.set('graph', tagged('work'))
  expect(await last()).toEqual({ tint: [1], shown: [1] })
  given.set('graph', tagged('gone'))
  expect(await last()).toEqual({ tint: [-1], shown: [0] })
  await unmount(app)
  vi.restoreAllMocks()
  vi.useRealTimers()
})
