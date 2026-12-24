import type { Turn } from '../../ai-providers/src/api'
import { CanvasStore } from '../../canvas/src/api'
import { tabOverview, toggleTabOverview, type Tab, workspace } from '../../workspace/src/api'
import { answered, asked, type Talk, talkOf } from './ai'
import {
  box,
  checkbox,
  frame,
  front,
  type LoopScene,
  opened,
  palette,
  phone,
  picked,
  rest,
  scheme,
  search,
  shown,
  stepOf,
  stepper,
  tabs,
} from './kit'
import { keysOf, type Move, PAUSE, typedAt } from './motion'
import type { Pointer } from './pointer'
import type { Stage } from './run'
import { TEAM } from './scenes'
import { CHECKLIST, NOTES, RIDE_DATA, ROOT } from './space'
import { writer, type Written } from './writer'

const RIDE = '- [ ] Ride test'
const ADDED = [
  { after: RIDE, from: 4000, keys: keysOf('Book the river loop for Saturday', 80, 0.85) },
  { after: '- [ ] Shop window', from: 4700, keys: keysOf('Lights for the window display', 81, 0.85) },
]
const QUERY = keysOf('ride', 82, 1.2, false)
const ANSWER =
  'The river loop is booked and the ride test is done. Left: lights for the shop window, and the press kit goes out after the embargo lifts on Thursday.'.split(
    ' ',
  )
const T = {
  tree: 1600,
  note: 3200,
  tick: 10500,
  search: 12200,
  query: 12800,
  picked: 15200,
  overview: 17500,
  board: 19700,
  ask: 21700,
  asked: 22300,
  answer: 23200,
  answered: 26600,
  shut: 28700,
  home: 30200,
  end: 34000,
}
const EDGES = [T.tree, T.note, T.search, T.picked, T.overview, T.board, T.ask, T.shut, T.home]
const HANDS = [
  { x: 130, y: -155 },
  { x: -150, y: 150 },
  { x: 60, y: 135 },
]
const BEFORE = NOTES[CHECKLIST] ?? ''
const PATH = `${ROOT}/${CHECKLIST}`
function checklistAt(ms: number): Written {
  let text = BEFORE
  const carets: Written['carets'] = []
  ADDED.forEach(({ after, from, keys }, who) => {
    const typed = typedAt(keys, ms - from)
    const at = text.indexOf(after) + after.length
    const line = typed && `\n- [ ] ${typed}`
    text = text.slice(0, at) + line + text.slice(at)
    if (ms < from + keys.took + 600) carets.push({ who, head: at + line.length })
  })
  return { text: ms >= T.tick + PAUSE ? text.replace(RIDE, RIDE.replace('[ ]', '[x]')) : text, carets }
}
function turnsAt(ms: number): Turn[] {
  if (ms < T.asked) return []
  const question = asked('What is left before the launch?')
  if (ms < T.answer) return [question]
  const words = Math.max(1, Math.ceil((ANSWER.length * (ms - T.answer)) / (T.answered - T.answer)))
  return [question, answered({ kind: 'text', text: ANSWER.slice(0, words).join(' ') })]
}
function board({ canvas }: Stage) {
  const view = phone() ? { x: 40, y: -115, scale: 0.62 } : { x: 10, y: -10, scale: 1 }
  let handsAt = -Infinity
  return (now: number) => {
    const store = CanvasStore.drawing(canvas.note, workspace.tabs)
    if (!store) return
    const { x, y, scale } = store.camera
    if (x !== view.x || y !== view.y || scale !== view.scale) store.camera = view
    if (now - handsAt < 90) return
    handsAt = now
    const time = now / 1000
    store.plane.handsAre(
      TEAM.map((one, index) => ({
        id: index + 1,
        name: one.name,
        colour: one[scheme()],
        at: {
          x: (HANDS[index]?.x ?? 0) + 7 * Math.sin(time * 0.8 + index * 2.1),
          y: (HANDS[index]?.y ?? 0) + 5 * Math.sin(time * 1.1 + index * 1.3),
        },
        stroke: null,
      })),
    )
  }
}
const left = box('[data-side-toggle="left"]')
const right = box('[data-side-toggle="right"]')
const MOVES: readonly Move[] = [
  { at: 0, to: rest },
  { at: 900, to: rest },
  { at: T.tree - PAUSE, to: left, press: true },
  { at: T.note - PAUSE, to: box(`.row[data-path="${PATH}"]`), press: true },
  { at: T.note + 1500, to: rest },
  { at: T.tick - 1200, to: rest },
  { at: T.tick, to: checkbox('Ride test'), press: true },
  { at: T.search - PAUSE, to: search, press: true },
  { at: T.query + 900, to: picked },
  { at: T.picked - PAUSE, to: picked, press: true },
  { at: T.overview - PAUSE, to: tabs, press: true },
  { at: T.board - PAUSE, to: box('button.window[aria-label="Board"]'), press: true },
  ...(__AI__
    ? [
        { at: T.ask - PAUSE, to: right, press: true },
        { at: T.asked + 900, to: rest },
        { at: T.shut - 1400, to: rest },
        { at: T.shut - PAUSE, to: right, press: true },
      ]
    : []),
  ...(phone() ? [] : [{ at: T.home - PAUSE, to: left, press: true }]),
  { at: T.home + 1500, to: rest },
]
export function flowScene(stage: Stage, you: Pointer): LoopScene {
  const paint = board(stage)
  const query = palette()
  let checklist: Tab | null = null
  let ride: Tab | null = null
  let talk: Talk | null = null
  let tree = false
  let asking = false
  const write = writer(() => checklist)
  const go = stepper(async (to) => {
    const wantTree = phone() ? to === 1 : to >= 1 && to <= 8
    if (wantTree !== tree) {
      tree = wantTree
      if (tree) {
        workspace.revealFolder(`${ROOT}/Launch`)
        workspace.showPanel('tree')
      } else workspace.closePanel('left')
    }
    front(to === 2 || to === 3 ? checklist : to === 4 || to === 5 ? ride : stage.canvas)
    if ((to === 5) !== tabOverview.open) toggleTabOverview()
    if (__AI__ && (to === 7) !== asking) {
      asking = to === 7
      if (asking) workspace.showPanel('ask')
      else workspace.closeRight()
    }
    await frame()
  })
  return {
    period: T.end,
    ready: async () => {
      checklist = await opened(PATH)
      ride = await opened(`${ROOT}/${RIDE_DATA}`)
      front(stage.canvas)
      if (__AI__) talk = await talkOf('Launch')
    },
    tick: (ms, now) => {
      const step = stepOf(ms, EDGES) % EDGES.length
      query(step === 3 ? typedAt(QUERY, ms - T.query) : null)
      go(step)
      if ((step <= 1 || step >= 6) && !tabOverview.open) paint(now)
      write(step === 2 || step === 3 ? checklistAt(ms) : { text: BEFORE, carets: [] })
      talk?.tell(step === 7 ? turnsAt(ms) : [], step === 7 && ms >= T.asked && ms < T.answered)
      shown(you, ms, MOVES)
    },
  }
}
