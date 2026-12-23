import { escape } from './html'
import { type Chart, readChart } from './chart-read'

const INK: readonly (readonly [string, string])[] = [
  ['--accent', '#5b4be0'],
  ['--canvas-4', '#08b94e'],
  ['--canvas-2', '#ec7500'],
  ['--canvas-6', '#7852ee'],
  ['--canvas-5', '#00b3b0'],
  ['--canvas-1', '#e93147'],
  ['--canvas-3', '#d9a600'],
]
function colour(at: number): string {
  const [token, hex] = INK[at % INK.length] ?? ['--accent', '#5b4be0']
  return `var(${token}, ${hex})`
}
const WIDTH = 640
const HEIGHT = 340
const PAD = { top: 24, right: 16, bottom: 40, left: 48 }
const PLOT = {
  x: PAD.left,
  y: PAD.top,
  w: WIDTH - PAD.left - PAD.right,
  h: HEIGHT - PAD.top - PAD.bottom,
}
const MIDDLE = { x: WIDTH / 2, y: (HEIGHT - PAD.bottom + PAD.top) / 2 }
const RADIUS = Math.min(WIDTH, HEIGHT - PAD.bottom) / 2 - PAD.top
const TOP = -Math.PI / 2
const GRID = 4
const round = (value: number): string => (Math.round(value * 100) / 100).toString()
export interface ChartOptions {
  locale?: string | undefined
}
function sayer(options?: ChartOptions): (value: number) => string {
  const format = new Intl.NumberFormat(options?.locale)
  return (value) => format.format(Math.abs(value) > 1e15 ? value : Math.round(value * 100) / 100 + 0)
}
type Said = (value: number) => string
const hint = (name: string, value: number, said: Said): string =>
  `<title>${escape(`${name ? `${name}: ` : ''}${said(value)}`)}</title>`
const dot = (point: string, which: number, title: string): string => {
  const [x = '', y = ''] = point.split(',')
  return `<circle class="chart-dot" cx="${x}" cy="${y}" r="3" fill="${colour(which)}">${title}</circle>`
}
const LARGEST = 1e280
const SMALLEST = 1e-300
const SHRUNK = 1e20
const EDGE = Number.MAX_VALUE / SHRUNK
function span(chart: Chart): { low: number; high: number; step: number } {
  const every = chart.series.flatMap((one) => one.data)
  const top = every.reduce((high, one) => Math.max(high, one), 0)
  const bottom = every.reduce((low, one) => Math.min(low, one), 0)
  if (top - bottom < SMALLEST) return { low: 0, high: 1, step: 0.25 }
  const reach = top - bottom
  const rough = reach / (GRID - 1)
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((one) => one * power).find((one) => one >= rough / 1.5) ?? 1
  return {
    low: Math.max(Math.floor(bottom / step) * step, -EDGE),
    high: Math.min(Math.ceil(top / step) * step, EDGE),
    step,
  }
}
function marks(low: number, high: number, step: number): number[] {
  const first = low <= -EDGE ? Math.ceil(low / step) * step : low
  const last = high >= EDGE ? high : high + step / 2
  const out: number[] = []
  for (let value = first; value <= last; value += step) out.push(value)
  return out
}
const text = (words: string, x: number, y: number, className: string, anchor = 'middle'): string =>
  `<text class="${className}" x="${round(x)}" y="${round(y)}" text-anchor="${anchor}">${escape(words)}</text>`
function frame(chart: Chart, low: number, high: number, step: number, said: Said): string {
  const out: string[] = []
  for (const value of marks(low, high, step)) {
    const y = PLOT.y + PLOT.h * ((high - value) / (high - low))
    out.push(`<line class="chart-grid" x1="${PLOT.x}" y1="${round(y)}" x2="${PLOT.x + PLOT.w}" y2="${round(y)}"/>`)
    out.push(text(said(value), PLOT.x - 8, y + 4, 'chart-tick', 'end'))
  }
  const across = PLOT.w / Math.max(1, longest(chart))
  for (const [at, label] of chart.labels.slice(0, longest(chart)).entries()) {
    out.push(text(label, PLOT.x + across * (at + 0.5), HEIGHT - PAD.bottom + 20, 'chart-label'))
  }
  return out.join('')
}
const longest = (chart: Chart): number =>
  chart.series.map((one) => one.data.length).reduce((high, one) => Math.max(high, one), 1)
function bars(chart: Chart, low: number, high: number, said: Said): string {
  const points = longest(chart)
  const step = PLOT.w / points
  const room = step * 0.72
  const each = room / chart.series.length
  const zero = PLOT.y + PLOT.h * (high / (high - low))
  const out: string[] = []
  for (const [which, series] of chart.series.entries()) {
    for (const [at, value] of series.data.entries()) {
      const top = PLOT.y + PLOT.h * ((high - Math.max(value, 0)) / (high - low))
      const bottom = PLOT.y + PLOT.h * ((high - Math.min(value, 0)) / (high - low))
      const x = PLOT.x + step * at + (step - room) / 2 + each * which
      const height = Math.max(1, bottom - top)
      out.push(
        `<rect class="chart-bar" x="${round(x)}" y="${round(top)}" width="${round(Math.max(1, each - 2))}" height="${round(height)}" fill="${colour(which)}">${hint(series.title, value, said)}</rect>`,
      )
    }
  }
  out.push(`<line class="chart-axis" x1="${PLOT.x}" y1="${round(zero)}" x2="${PLOT.x + PLOT.w}" y2="${round(zero)}"/>`)
  return out.join('')
}
function lines(chart: Chart, low: number, high: number, said: Said, joined: boolean): string {
  const step = PLOT.w / longest(chart)
  const out: string[] = []
  for (const [which, { title, data }] of chart.series.entries()) {
    const points = data.map((value, at) => {
      const y = PLOT.y + PLOT.h * ((high - value) / (high - low))
      return `${round(PLOT.x + step * (at + 0.5))},${round(y)}`
    })
    if (joined) {
      out.push(`<polyline class="chart-line" points="${points.join(' ')}" fill="none" stroke="${colour(which)}"/>`)
    }
    out.push(...points.map((point, at) => dot(point, which, hint(title, data[at] ?? 0, said))))
  }
  return out.join('')
}
const wedge = (chart: Chart, which: number, path: string, value: number, said: Said): string =>
  `<path class="chart-slice" d="${path}" fill="${colour(which)}">${hint(chart.labels[which] ?? '', value, said)}</path>`
const firstOf = (chart: Chart): number[] => (chart.series[0]?.data ?? []).map((one) => Math.max(0, one))
function pie(chart: Chart, hole: number, said: Said): string {
  const values = firstOf(chart)
  const total = values.reduce((sum, one) => sum + one, 0)
  let turned = TOP
  return values
    .map((value, which) => {
      const sweep = (value / total) * Math.PI * 2
      if (!(sweep > 0)) return ''
      const from = turned
      turned += sweep
      const path = sweep >= Math.PI * 2 - 1e-9 ? ring(hole) : slice(RADIUS, hole, from, turned)
      return wedge(chart, which, path, value, said)
    })
    .join('')
}
function polar(chart: Chart, high: number, said: Said): string {
  const values = firstOf(chart)
  const sweep = (Math.PI * 2) / values.length
  return values
    .map((value, which) => {
      const from = TOP + sweep * which
      return value > 0 ? wedge(chart, which, slice((RADIUS * value) / high, 0, from, from + sweep), value, said) : ''
    })
    .join('')
}
function radar(chart: Chart, low: number, high: number, step: number, said: Said): string {
  const count = Math.max(3, longest(chart))
  const spoke = (which: number) => TOP + (which / count) * Math.PI * 2
  const reach = (value: number, which: number) => at((RADIUS * (value - low)) / (high - low), spoke(which))
  const around = (value: (which: number) => number) =>
    Array.from({ length: count }, (_, which) => reach(value(which), which)).join(' ')
  const out = marks(low, high, step)
    .slice(1)
    .map((value) => `<polygon class="chart-grid" points="${around(() => value)}" fill="none"/>`)
  for (let which = 0; which < count; which++) {
    const [x, y] = at(RADIUS, spoke(which)).split(',')
    out.push(`<line class="chart-grid" x1="${MIDDLE.x}" y1="${MIDDLE.y}" x2="${x ?? 0}" y2="${y ?? 0}"/>`)
    const label = chart.labels[which]
    if (label === undefined) continue
    const [left = 0, top = 0] = at(RADIUS + 14, spoke(which))
      .split(',')
      .map(Number)
    const across = Math.cos(spoke(which))
    const anchor = Math.abs(across) < 0.2 ? 'middle' : across > 0 ? 'start' : 'end'
    out.push(text(label, left, top + 4, 'chart-label', anchor))
  }
  for (const [which, { title, data }] of chart.series.entries()) {
    const ink = colour(which)
    out.push(
      `<polygon class="chart-area" points="${around((one) => data[one] ?? low)}" fill="${ink}" stroke="${ink}"/>`,
    )
    out.push(...data.map((value, one) => dot(reach(value, one), which, hint(title, value, said))))
  }
  return out.join('')
}
const at = (radius: number, angle: number): string =>
  `${round(MIDDLE.x + radius * Math.cos(angle))},${round(MIDDLE.y + radius * Math.sin(angle))}`
function slice(radius: number, hole: number, from: number, to: number): string {
  const big = to - from > Math.PI ? 1 : 0
  const inner = radius * hole
  if (hole === 0) {
    return `M ${MIDDLE.x},${MIDDLE.y} L ${at(radius, from)} A ${radius},${radius} 0 ${big} 1 ${at(radius, to)} Z`
  }
  return (
    `M ${at(radius, from)} A ${radius},${radius} 0 ${big} 1 ${at(radius, to)}` +
    ` L ${at(inner, to)} A ${inner},${inner} 0 ${big} 0 ${at(inner, from)} Z`
  )
}
function ring(hole: number): string {
  const { x, y } = MIDDLE
  const circle = (r: number, sweep: 0 | 1) =>
    `M ${round(x - r)},${y} A ${r},${r} 0 1 ${sweep} ${round(x + r)},${y} A ${r},${r} 0 1 ${sweep} ${round(x - r)},${y} Z`
  return hole === 0 ? circle(RADIUS, 1) : `${circle(RADIUS, 1)} ${circle(RADIUS * hole, 0)}`
}
function legend(chart: Chart): string {
  const sliced = chart.kind === 'pie' || chart.kind === 'donut'
  const named = sliced ? chart.labels.slice(0, chart.series[0]?.data.length ?? 0) : chart.series.map((one) => one.title)
  const keys = named.map((name, which) =>
    name === ''
      ? ''
      : `<span class="chart-key"><span class="chart-swatch" style="background: ${colour(which)}"></span>${escape(name)}</span>`,
  )
  return keys.filter(Boolean).length < 2 ? '' : `<div class="chart-keys">${keys.join('')}</div>`
}
export function chartSvg(chart: Chart, options?: ChartOptions): string {
  const huge = chart.series.some((one) => one.data.some((value) => Math.abs(value) > LARGEST))
  const say = sayer(options)
  const back = (value: number) => {
    const whole = Number((value * SHRUNK).toPrecision(15))
    return Number.isFinite(whole) ? whole : Math.sign(value) * Number.MAX_VALUE
  }
  const said = huge ? (value: number) => say(back(value)) : say
  const drawn = huge
    ? {
        ...chart,
        series: chart.series.map((one) => ({
          ...one,
          data: one.data.map((value) => value / SHRUNK),
        })),
      }
    : chart
  const { low, high, step } = span(drawn)
  const body = drawing(drawn, low, high, step, said)
  return `<svg class="chart-svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" preserveAspectRatio="xMidYMid meet">${body}</svg>`
}
function drawing(chart: Chart, low: number, high: number, step: number, said: Said): string {
  const framed = (marks: string) => `${frame(chart, low, high, step, said)}${marks}`
  switch (chart.kind) {
    case 'pie':
      return pie(chart, 0, said)
    case 'donut':
      return pie(chart, 0.58, said)
    case 'polar':
      return polar(chart, high, said)
    case 'radar':
      return radar(chart, low, high, step, said)
    case 'line':
      return framed(lines(chart, low, high, said, true))
    case 'scatter':
      return framed(lines(chart, low, high, said, false))
    case 'bar':
      return framed(bars(chart, low, high, said))
  }
}
export function chartFigure(source: string, options?: ChartOptions): string | null {
  const chart = readChart(source)
  if (chart === null) return null
  const title = chart.title === null ? '' : `<figcaption>${escape(chart.title)}</figcaption>`
  return `<figure class="chart" data-kind="${chart.kind}">${chartSvg(chart, options)}${legend(chart)}${title}</figure>\n`
}
