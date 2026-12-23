import type { Turn } from '../../ai-providers/src/api'
import { overlays } from '../../ui-kit/src/api'
import { paletteWords, tabOverview, toggleTabOverview, type Tab, workspace } from '../../workspace/src/api'
import { streamed, type Talk, talkOf } from './ai'
import { drifted, painter } from './board'
import { opened, phone, rest, shown, stepOf, stepper, type LoopScene } from './kit'
import { keysOf, type Move, PAUSE, typedAt } from './motion'
import { boxOf, type Pointer, searchButton } from './pointer'
import type { Stage } from './run'
import { cardsOf, HOME, LINES } from './scenes'
import { CHECKLIST, NOTES, RIDE_DATA, ROOT } from './space'
import { writer, type Written } from './writer'

const RIDE = '- [ ] Ride test'
const ADDED = [
  { after: RIDE, from: 4000, keys: keysOf('Book the river loop for Saturday', 80, 0.85) },
  { after: '- [ ] Shop window', from: 4700, keys: keysOf('Lights for the window display', 81, 0.85) },
]
const ASKED = 'What is left before the launch?'
const ANSWER =
  'The river loop is booked and the ride test is done. Left: lights for the shop window, and the press kit goes out after the embargo lifts on Thursday.'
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
const HANDS = [{ x: 130, y: -155 }, HOME[1], HOME[2]]
const BEFORE = NOTES[CHECKLIST] ?? ''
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
export function flowScene(stage: Stage, you: () => Pointer): LoopScene {
  const query = keysOf('ride', 82, 1.2, false)
  const board = { nodes: cardsOf(location.origin), edges: LINES, ink: [] }
  const paint = painter(stage)
  let checklist: Tab | null = null
  let ride: Tab | null = null
  let talk: Talk | null = null
  let shownQuery: string | null = null
  const path = `${ROOT}/${CHECKLIST}`
  const write = writer(() => checklist)
  let tree = false
  let palette = false
  let right = false
  const go = stepper(async (to) => {
    const wantTree = phone() ? to === 1 : to >= 1 && to <= 8
    if (wantTree !== tree) {
      tree = wantTree
      if (tree) {
        workspace.revealFolder(`${ROOT}/Launch`)
        workspace.showPanel('tree')
      } else workspace.closePanel('left')
    }
    const tab = to === 2 || to === 3 ? checklist : to === 4 || to === 5 ? ride : stage.canvas
    if (tab && workspace.activeTabId !== tab.id) workspace.activate(tab.id)
    if ((to === 3) !== palette) {
      palette = to === 3
      shownQuery = null
      if (!palette) overlays.escape()
    }
    if ((to === 5) !== tabOverview.open) toggleTabOverview()
    if (__AI__ && (to === 7) !== right) {
      right = to === 7
      if (right) workspace.showPanel('ask')
      else workspace.closeRight()
    }
    await new Promise((done) => requestAnimationFrame(done))
  })
  const turnsAt = (ms: number): Turn[] => {
    if (ms < T.asked) return []
    const turns: Turn[] = [
      {
        id: 'flow-0',
        role: 'you',
        at: 0,
        parts: [{ kind: 'text', text: ASKED }],
        draft: { text: ASKED, attachments: [] },
      },
    ]
    if (ms < T.answer) return turns
    const text = streamed(ANSWER, (ms - T.answer) / (T.answered - T.answer))
    turns.push({ id: 'flow-1', role: 'model', at: 0, parts: [{ kind: 'text', text }] })
    return turns
  }
  const tickBox = () => {
    for (const line of document.querySelectorAll('.cm-line')) {
      if (line.textContent.trim() !== 'Ride test') continue
      const box = (line.querySelector('input[type="checkbox"]') ?? line).getBoundingClientRect()
      return { x: box.left + Math.min(box.width, 16) / 2, y: box.top + box.height / 2 }
    }
    return null
  }
  return {
    period: T.end,
    still: 0,
    ready: async () => {
      checklist = await opened(path)
      ride = await opened(`${ROOT}/${RIDE_DATA}`)
      workspace.activate(stage.canvas.id)
      if (__AI__) talk = await talkOf('Launch')
    },
    tick: (phase, now) => {
      const ms = phase * T.end
      const step = stepOf(ms, EDGES) % EDGES.length
      go(step)
      if ((step <= 1 || step >= 6) && !tabOverview.open)
        paint(
          board,
          phone() ? { x: 40, y: -115, scale: 0.62 } : { x: 10, y: -10, scale: 1 },
          () => drifted(HANDS, now / 1000),
          now,
        )
      write(step === 2 || step === 3 ? checklistAt(ms) : { text: BEFORE, carets: [] })
      if (step === 3) {
        const words = typedAt(query, ms - T.query)
        if (words !== shownQuery) {
          shownQuery = words
          paletteWords.words = words
        }
      }
      talk?.tell(step === 7 ? turnsAt(ms) : [], step === 7 && ms >= T.asked && ms < T.answered)
      const tabs = () => boxOf('button.overview[aria-label="Tabs"]')
      const left = () => boxOf('[data-side-toggle="left"]')
      const right = () => boxOf('[data-side-toggle="right"]')
      const moves: Move[] = [
        { at: 0, to: rest },
        { at: 900, to: rest },
        { at: T.tree - PAUSE, to: left, press: true },
        { at: T.note - PAUSE, to: () => boxOf(`.row[data-path="${path}"]`), press: true },
        { at: T.note + 1500, to: rest },
        { at: T.tick - 1200, to: rest },
        { at: T.tick, to: tickBox, press: true },
        { at: T.search - PAUSE, to: searchButton, press: true },
        { at: T.query + 900, to: () => boxOf('[role="option"][aria-selected="true"]') },
        { at: T.picked - PAUSE, to: () => boxOf('[role="option"][aria-selected="true"]'), press: true },
        { at: T.overview - PAUSE, to: tabs, press: true },
        { at: T.board - PAUSE, to: () => boxOf('button.window[aria-label="Board"]'), press: true },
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
      shown(you(), ms, moves)
    },
  }
}
