import { keep, samePath } from '../../platform/src/api'
import { spaceMoving, tabOverview, toggleTabOverview, type Tab, workspace } from '../../workspace/src/api'
import { box, Carried, frame, front, nudged, pause, rest, stepOf, stepper, tabs, walking, type LoopScene } from './kit'
import { type Move, PAUSE } from './motion'
import type { Pointer } from './pointer'
import type { Stage } from './run'
import { PAGE_TITLE } from './space'

const T = {
  lift: 4560,
  dropped: 7000,
  opened: 9300,
  back: 12300,
  liftBack: 13960,
  home: 16500,
  board: 18300,
  again: 21800,
  end: 26000,
}
const EDGES = [T.dropped, T.opened, T.back, T.home, T.board, T.again]
const STATES: readonly { open: boolean; page: 'Kestrel' | 'Harbor'; tab: 'board' | 'opening' }[] = [
  { open: true, page: 'Kestrel', tab: 'board' },
  { open: true, page: 'Harbor', tab: 'board' },
  { open: false, page: 'Harbor', tab: 'opening' },
  { open: true, page: 'Harbor', tab: 'opening' },
  { open: true, page: 'Kestrel', tab: 'opening' },
  { open: false, page: 'Kestrel', tab: 'board' },
  { open: true, page: 'Kestrel', tab: 'board' },
]
const LIFTED = 'opacity:0.92;box-shadow:0 14px 34px rgb(0 0 0 / 0.35)'
const bubble = (name: string) => `button.window[aria-label="${name}"]`
const MOVES: readonly Move[] = [
  { at: 0, to: rest },
  { at: 2500, to: box(bubble('Birds')) },
  { at: 3500, to: box(bubble('Walks')) },
  { at: T.lift - PAUSE, to: box(bubble(PAGE_TITLE)), press: true },
  { at: T.dropped, to: nudged(box(bubble('Menu')), -30, 70), drag: true },
  { at: T.opened - PAUSE, to: box(bubble('Opening week')), press: true },
  { at: T.opened + 1300, to: rest },
  { at: T.back - PAUSE, to: tabs, press: true },
  { at: T.liftBack - PAUSE, to: box(bubble(PAGE_TITLE)), press: true },
  { at: T.home, to: nudged(box(bubble('Board')), 70, -20), drag: true },
  { at: T.board - PAUSE, to: box(bubble('Board')), press: true },
  { at: T.board + 1400, to: rest },
  { at: T.again - PAUSE, to: tabs, press: true },
  { at: T.again + 1600, to: rest },
]
const overview = (open: boolean) => {
  if (tabOverview.open !== open) toggleTabOverview()
}
export function bubblesScene({ canvas, page }: Stage, you: Pointer): LoopScene {
  const walk = walking(you, MOVES)
  const carried = new Carried()
  let opening: Tab | null = null
  const show = async (tab: Tab) => {
    const space = workspace.spaceOfTab(tab)
    if (space && workspace.activeSpaceId !== space) await workspace.showSpace(space)
    front(tab)
  }
  const move = async (name: string) => {
    const space = workspace.spaces.find((one) => samePath(one.root, `/${name}`))
    if (!page || !space || workspace.spaceOfTab(page) === space.id) return
    await (await spaceMoving()).moveToSpace([page.id], space.id)
    await frame()
    document.querySelector<HTMLButtonElement>('button.tidy')?.click()
  }
  const go = stepper(async (to) => {
    const state = STATES[to]
    if (!state) return
    carried.drop()
    await move(state.page)
    if (!state.open) overview(false)
    const tab = state.tab === 'board' ? canvas : opening
    if (tab) await show(tab)
    if (state.open) overview(true)
    await frame()
  })
  return {
    period: T.end,
    ready: async () => {
      keep('orden:overview-spaces', 'all')
      opening = workspace.tabs.find((one) => samePath(one.path, '/Harbor/Opening week.md')) ?? null
      await move('Harbor')
      await move('Kestrel')
      await show(canvas)
      overview(true)
      await pause(900)
    },
    tick: (ms) => {
      go(stepOf(ms, EDGES))
      walk(ms)
      if ((ms >= T.lift && ms < T.dropped) || (ms >= T.liftBack && ms < T.home)) {
        carried.lift(document.querySelector<HTMLElement>(bubble(PAGE_TITLE)), LIFTED)
        carried.hold(you.where(), 'scale(0.92) rotate(-2deg)')
      } else carried.drop()
    },
  }
}
