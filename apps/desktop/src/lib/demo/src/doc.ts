import type { Tab } from '../../workspace/src/api'
import { box, checkbox, front, opened, phone, rest, tabButton, until, walking, type LoopScene } from './kit'
import { keysOf, type Keys, type Move, PAUSE, typedAt } from './motion'
import type { Pointer } from './pointer'
import { REPORT, RIDE_DATA, ROOT, ROUTES } from './space'
import { writer, type Written } from './writer'

interface Part {
  who: number
  units: string | readonly string[]
  fence?: string
}
const OPEN = '- [ ] Book the café'
const SHUT = '- [x] Book the café'
export const partsOf = (origin: string): readonly Part[] => [
  { who: 0, units: 'Saturday on the river loop. Three riders, one flat tyre, **48 minutes**.' },
  { who: 1, units: '\n## Before we ride\n- [x] Tyres at 4 bar\n- [x] Lights charged\n' + OPEN },
  {
    who: 0,
    units: [
      ...Array.from('\n## Speed\n$$\nv ='),
      ' \\frac{14\\ \\text{km}}{0.8\\ \\text{h}}',
      ' \\approx',
      ' 17.5',
      '\\ \\text{km/h}',
    ],
    fence: '$$',
  },
  { who: 2, units: '\n```js\nconst speed = km / (minutes / 60)', fence: '```' },
  { who: 1, units: '\n| Rider | km | min |\n| --- | --- | --- |\n| Mara | 14 | 48 |\n| Jonas | 14 | 51 |' },
  { who: 2, units: `\nRoutes for next week: [Weekend routes](${origin}${ROUTES})` },
]
const TABLE = /\n\| -+ \| -+ \| -/
const PACE = 0.78
interface Typed {
  who: number
  fence: string | undefined
  keys: Keys
  start: number
}
export function planOf(origin: string): { typed: Typed[]; done: number } {
  const free = [1800, 3600, 6400]
  const typed = partsOf(origin).map(({ who, units, fence }, index) => {
    const keys = keysOf(units, 70 + index, PACE)
    const start = free[who] ?? 0
    free[who] = start + keys.took + 700
    return { who, fence, keys, start }
  })
  return { typed, done: free.reduce((most, one) => Math.max(most, one), 0) }
}
export function builtAt(plan: ReturnType<typeof planOf>, ms: number, ticked: boolean): Written {
  let text = ''
  const carets: Written['carets'] = []
  for (const { who, fence, keys, start } of plan.typed) {
    if (ms < start) continue
    const typed = typedAt(keys, ms - start)
    const closed = fence && typed.includes(fence)
    const drawn = fence === '$$' ? closed : TABLE.test(typed)
    text += typed
    const end = text.length
    text += closed ? `\n${fence}\n` : '\n'
    if (ms < start + keys.took + 600) carets.push({ who, head: drawn ? text.length : end })
  }
  return { text: ticked ? text.replace(OPEN, SHUT) : text, carets }
}
function follow() {
  const scroller = [...document.querySelectorAll<HTMLElement>('.cm-scroller')].find((one) => one.offsetParent)
  const last = scroller?.querySelector('.cm-content > :last-child')
  if (!scroller || !last) return
  const bottom = last.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop
  const step = (Math.max(0, bottom + 70 - scroller.clientHeight) - scroller.scrollTop) * 0.06
  if (Math.abs(step) > 0.3) scroller.scrollTop += step
}
export function docScene(you: Pointer): LoopScene {
  const plan = planOf(location.origin)
  const at = { tab: 1300, tick: plan.done + 900, back: plan.done + 3600 }
  let report: Tab | null = null
  let ride: Tab | null = null
  const write = writer(() => report)
  const tick: Move = { at: at.tick, to: checkbox('Book the café'), press: true }
  const moves: readonly Move[] = phone()
    ? [{ at: 0, to: rest }, tick, { at: at.tick + 1600, to: rest }]
    : [
        { at: 0, to: rest },
        { at: at.tab, to: tabButton(() => report), press: true },
        { at: at.tab + 1700, to: rest },
        tick,
        { at: at.back, to: tabButton(() => ride), press: true },
        { at: at.back + 1300, to: rest },
      ]
  const walk = walking(you, moves)
  return {
    period: plan.done + 5200,
    ready: async () => {
      report = await opened(`${ROOT}/${REPORT}`)
      ride = await opened(`${ROOT}/${RIDE_DATA}`)
      await until(box('.katex'))
    },
    tick: (ms) => {
      const writing = ms >= at.tab + PAUSE && ms < at.back + PAUSE
      front(writing ? report : ride)
      if (writing || ms < at.tab) write(builtAt(plan, ms, ms >= at.tick + PAUSE))
      if (writing) follow()
      walk(ms)
    },
  }
}
