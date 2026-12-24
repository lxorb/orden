import { CanvasStore } from '../../canvas/src/api'
import { type Tab, workspace } from '../../workspace/src/api'
import {
  type LoopScene,
  front,
  nudged,
  opened,
  palette,
  pause,
  phone,
  picked,
  rest,
  scheme,
  search,
  shown,
  stepOf,
  stepper,
  tabButton,
  until,
} from './kit'
import { todosScene } from './todos'
import { docScene } from './doc'
import { talkScene } from './talk'
import { flowScene } from './flow'
import { bubblesScene } from './bubbles'
import { DONE, talkOf } from './ai'
import { inkAt } from './ink'
import { onPlane, Pointer } from './pointer'
import { keysOf, type Move, typedAt } from './motion'
import type { Stage } from './run'
import { TEAM } from './scenes'
import { RIDE_DATA, ROOT, ROUTES, INTERVIEWS, SPEC } from './space'

const PAGES = 22000
function aiScene({ page }: Stage, you: Pointer): LoopScene {
  return {
    period: 1,
    ready: async () => {
      if (page) {
        workspace.activate(page.id)
        await pause(200)
        document.querySelector<HTMLButtonElement>('.card .rows .orden-button:not(.is-quiet)')?.click()
      }
      workspace.showPanel('ask')
      await pause(300)
      const talk = await talkOf('Weekend routes')
      talk.tell(DONE, false)
      if (phone()) workspace.openChat(talk.id, 'Weekend routes')
      else (await until(() => document.querySelector('iframe'))).src = location.origin + ROUTES
    },
    tick: () => {
      you.show(rest())
      if (!phone()) document.querySelector('iframe')?.contentWindow?.scrollTo(0, 1e6)
    },
  }
}
function pagesScene(pen: Pointer): LoopScene {
  let spec: Tab | null = null
  let inked = ''
  return {
    period: PAGES,
    ready: async () => {
      await workspace.openPdf(`${ROOT}/${SPEC}`)
      const tab = await until(() => workspace.tabs.find((one) => one.path?.endsWith('.pages')))
      await until(() => CanvasStore.drawing(tab.note, workspace.tabs))
      spec = tab
      front(tab)
      await until(() => document.querySelector('.pages canvas.there'))
    },
    tick: (ms) => {
      front(spec)
      const held = spec && CanvasStore.drawing(spec.note, workspace.tabs)
      const page = held?.canvas.nodes.find((one) => one.type === 'page')
      if (!held || !page) return
      const { strokes, tip } = inkAt(ms / PAGES, page, TEAM[2][scheme()])
      const key = JSON.stringify(strokes.map(({ id, points }) => [id, points.length, points.at(-1)]))
      if (key !== inked) {
        inked = key
        const ink = held.canvas.ink.filter((one) => !one.id.startsWith('demo-'))
        held.plane.arrived({ ...held.canvas, ink: [...ink, ...strokes] })
      }
      pen.show(onPlane('.pages', held.camera, tip))
    },
  }
}
function searchScene({ canvas }: Stage, you: Pointer): LoopScene {
  const queries = [
    { step: 1, from: 2500, keys: keysOf('ride', 61, 1.2, false) },
    { step: 3, from: 10200, keys: keysOf('interviews', 62, 1.1) },
  ]
  const ask = palette()
  let found: readonly Tab[] = []
  const go = stepper(async (to) => {
    if (to !== 1 && to !== 3) front(found[to / 2 - 1] ?? canvas)
    await pause(0)
  })
  const moves: readonly Move[] = [
    { at: 0, to: rest },
    { at: 900, to: rest },
    { at: 1800, to: search, press: true },
    { at: 3400, to: nudged(search, 60, 50) },
    { at: 5600, to: picked, press: true },
    { at: 7600, to: rest },
    { at: 9300, to: search, press: true },
    { at: 11000, to: nudged(search, 50, 60) },
    { at: 13800, to: picked, press: true },
    { at: 15800, to: rest },
    { at: 18300, to: tabButton(() => canvas), press: true },
    { at: 20000, to: rest },
  ]
  return {
    period: 23000,
    ready: async () => {
      found = [await opened(`${ROOT}/${RIDE_DATA}`), await opened(`${ROOT}/${INTERVIEWS}`)]
      front(canvas)
    },
    tick: (ms) => {
      const step = stepOf(ms, [2000, 6000, 9700, 14200, 18700])
      const query = queries.find((one) => one.step === step)
      ask(query ? typedAt(query.keys, ms - query.from) : null)
      go(step)
      shown(you, ms, moves)
    },
  }
}
export function sceneOf(name: string | null, stage: Stage): LoopScene {
  const you = () => new Pointer(phone() ? 'touch' : 'mouse')
  if (__AI__ && name === 'ai') return aiScene(stage, you())
  if (name === 'pages') return pagesScene(new Pointer(phone() ? 'touch' : 'pen'))
  if (name === 'chat') return talkScene(you())
  if (name === 'bubbles') return bubblesScene(stage, you())
  if (name === 'markdown') return docScene(you())
  if (name === 'search') return searchScene(stage, you())
  if (name === 'todos') return todosScene(you())
  return flowScene(stage, you())
}
