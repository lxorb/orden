import { CanvasStore, pens, tools } from '../../canvas/src/api'
import { webPages } from '@orden/contracts'
import { type Tab, workspace } from '../../workspace/src/api'
import { type LoopScene, front, pause, phone, rest, scheme, until } from './kit'
import { todosScene } from './todos'
import { docScene } from './doc'
import { talkScene } from './talk'
import { flowScene } from './flow'
import { bubblesScene } from './bubbles'
import { DONE, talkOf } from './ai'
import { inkAt, PAGES } from './ink'
import { onPlane, Pointer } from './pointer'
import type { Stage } from './run'
import { TEAM } from './scenes'
import { PAGE_TITLE, ROOT, ROUTES, SPEC } from './space'

function aiScene({ page }: Stage, you: Pointer): LoopScene {
  return {
    period: 1,
    ready: async () => {
      if (page) {
        workspace.activate(page.id)
        webPages().named(page.id, location.origin + ROUTES, PAGE_TITLE)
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
      const held = await until(() => CanvasStore.drawing(tab.note, workspace.tabs))
      spec = tab
      front(tab)
      await until(() => document.querySelector('.pages canvas.there'))
      if (phone()) held.camera = { x: held.camera.x - 116, y: held.camera.y - 180, scale: 0.8 }
      tools.pickPen(0)
    },
    tick: (ms) => {
      front(spec)
      const held = spec && CanvasStore.drawing(spec.note, workspace.tabs)
      const page = held?.canvas.nodes.find((one) => one.type === 'page')
      if (!held || !page) return
      pens.set({ tool: 'fountain', size: 1.9, colour: TEAM[2][scheme()] })
      const { strokes, tip } = inkAt(ms, page, tools.inkAt(1))
      const key = JSON.stringify(strokes.map(({ id, color, opacity, points }) => [id, color, opacity, points.at(-1)]))
      if (key !== inked) {
        inked = key
        const ink = held.canvas.ink.filter((one) => !one.id.startsWith('demo-'))
        held.plane.arrived({ ...held.canvas, ink: [...ink, ...strokes] })
      }
      pen.show(onPlane('.pages', held.camera, tip))
    },
  }
}
export function sceneOf(name: string | null, stage: Stage): LoopScene {
  const you = () => new Pointer(phone() ? 'touch' : 'mouse')
  if (__AI__ && name === 'ai') return aiScene(stage, you())
  if (name === 'pages') return pagesScene(new Pointer('pen'))
  if (name === 'chat') return talkScene(you())
  if (name === 'bubbles') return bubblesScene(stage, you())
  if (name === 'markdown') return docScene(you())
  if (name === 'todos') return todosScene(you())
  return flowScene(stage, you())
}
