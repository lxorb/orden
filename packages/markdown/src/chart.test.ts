import { describe, expect, test } from 'vitest'
import { chartFigure, chartSvg } from './chart'
import { readChart } from './chart-read'
import { renderMarkdown } from './index'

const SALES = `type: bar
title: Two quarters
labels: [Jan, Feb, Mar]
series:
  - title: Sales
    data: [3, 5, 2]
  - title: Costs
    data: [1, 2, 1]
`
const THREE = 'labels: [a, b, c]\nseries:\n  - title: One\n    data: [3, 1, 2]\n'
const drawn = (words: string, locale?: string): string => {
  const chart = readChart(words)
  if (!chart) throw new Error(`no chart in ${words}`)
  return chartSvg(chart, { locale })
}
const figureOf = (words: string, locale?: string) => chartFigure(words, { locale }) ?? ''
const count = (svg: string, mark: string) => svg.split(`class="chart-${mark}"`).length - 1

describe('reading a chart out of a fence', () => {
  const one = { title: '', data: [1] }
  const both = { title: '', data: [1, 2] }
  test.each<[string, object]>([
    [
      SALES,
      {
        kind: 'bar',
        title: 'Two quarters',
        labels: ['Jan', 'Feb', 'Mar'],
        series: [
          { title: 'Sales', data: [3, 5, 2] },
          { title: 'Costs', data: [1, 2, 1] },
        ],
      },
    ],
    ['title: "A count"\nstacked: true\nseries:\n  - data: [1]\n', { kind: 'bar', title: 'A count', series: [one] }],
    ['labels: [a, b]\nseries: [1, 2]\n', { labels: ['a', 'b'], series: [both] }],
    ['series:\n  - label: Sales\n    data: [1]\n', { series: [{ title: 'Sales', data: [1] }] }],
    ['series:\n  - 1\n  - 2\n', { series: [both] }],
    ['series:\n  - data: [1, x, 3]\n', { series: [{ title: '', data: [1, 0, 3] }] }],
    ['labels:\n- "a: b"\n- c\nseries: [1, 2]', { labels: ['a: b', 'c'] }],
    [
      'labels:\n  - a\n  - b\nseries:\n  - title: A\n    data:\n      - 1\n      - 2\n  - title: B\n    data:\n    - 3\n    - 4\n',
      {
        labels: ['a', 'b'],
        series: [
          { title: 'A', data: [1, 2] },
          { title: 'B', data: [3, 4] },
        ],
      },
    ],
    [
      'labels: [\n  a,\n  b\n]\nseries:\n  - title: s\n    data: [\n      1,\n      2\n    ]\n',
      { labels: ['a', 'b'], series: [{ title: 's', data: [1, 2] }] },
    ],
    ['series: [\n1,\n2\n]\n', { series: [both] }],
    ['# a note\nseries:\n  - data: [1]\n', { series: [one] }],
    ['series: [1, 2] # [3]', { series: [both] }],
    [
      'labels: [a, b] # note\ntitle: T # why\nseries:\n  - data: [1] # one\n',
      { labels: ['a', 'b'], title: 'T', series: [one] },
    ],
    ['labels: # the months\n  - a\nseries: # all\n  - data: # one\n      - 1\n', { labels: ['a'], series: [one] }],
    ['labels: [#1, #2]\nseries: [1, 2]', { labels: ['#1', '#2'] }],
    ['labels: [a #1, b #2] # note\nseries: [1, 2]', { labels: ['a #1', 'b #2'] }],
    ['title: #1 Sales\nseries: [1]', { title: '#1 Sales' }],
    ['title: Issue #12\nseries: [1]', { title: 'Issue' }],
  ])('%j', (words, chart) => {
    expect(readChart(words)).toMatchObject(chart)
  })
  test.each([
    ['line', 'line'],
    ['pie', 'pie'],
    ['doughnut', 'donut'],
    ['donut', 'donut'],
    ['scatter', 'scatter'],
    ['radar', 'radar'],
    ['polar', 'polar'],
    ['polarArea', 'polar'],
  ])('a %s is drawn as a %s', (type, kind) => {
    expect(figureOf(`type: ${type}\n${THREE}`)).toContain(`data-kind="${kind}"`)
  })
  test.each([
    ...['bubble', 'candlestick', 'constructor', '__proto__', 'toString'].map((type) => `type: ${type}\n${THREE}`),
    'type: scatter\nseries:\n  - data: [[1,2],[3,4]]\n',
    'series:\n  - data: [{x: 1, y: 2}]\n',
    'series:\n  - title: A\n    data:\n',
    'series:\n  - title: Sales\n',
    'data: [\n1,\n2\n]\n',
    'type: bar\n',
    'labels: [a, b]\n',
    '<p>not yaml at all</p>',
    '',
  ])('%j is no chart', (words) => {
    expect(chartFigure(words)).toBeNull()
  })
  test('a series beyond the twelfth is left out, and changes none of the twelve', () => {
    const rows = Array.from({ length: 14 }, (_, at) => ({ title: `S${at}`, data: [at] }))
    const words = rows.map(({ title, data }) => `  - title: ${title}\n    data: [${data.join()}]\n`)
    expect(readChart(`series:\n${words.join('')}`)?.series).toEqual(rows.slice(0, 12))
  })
})
describe('drawing it', () => {
  test.each<[string, Record<string, number>]>([
    [SALES, { bar: 6, grid: 4 }],
    ['series:\n  - data: [-4, 4]\n', { bar: 2, axis: 1 }],
    ['series:\n  - data: [0, 0]\n', { grid: 5 }],
    [`type: line\n${THREE}`, { line: 1, dot: 3 }],
    [`type: scatter\n${THREE}`, { line: 0, dot: 3 }],
    [`type: pie\n${THREE}`, { slice: 3 }],
    [`type: donut\n${THREE}`, { slice: 3 }],
    ['type: pie\nseries:\n  - data: [7]\n', { slice: 1 }],
    ['type: pie\nseries:\n  - data: [1.7e308, 1.7e308]\n', { slice: 2 }],
    [`type: polar\n${THREE}`, { slice: 3, area: 0 }],
    [`type: radar\n${THREE}`, { area: 1, label: 3, tick: 0 }],
    ['type: radar\nlabels: [a, b]\nseries:\n  - data: [1, 2]\n  - data: [2, 1]\n', { area: 2 }],
  ])('%j has %j', (words, marks) => {
    const svg = drawn(words)
    expect(Object.fromEntries(Object.keys(marks).map((mark) => [mark, count(svg, mark)]))).toEqual(marks)
  })
  test('in the colours the tokens name, as wide as the column, with each number to hover', () => {
    const svg = drawn(SALES)
    for (const part of ['var(--accent, #5b4be0)', 'var(--canvas-4, #08b94e)', 'viewBox="0 0 640 340"'])
      expect(svg).toContain(part)
    for (const part of ['>Jan<', '<title>Sales: 5</title>']) expect(svg).toContain(part)
    expect(svg).not.toContain('width="640"')
  })
  test('a donut has a hole, a pie has none', () => {
    expect(drawn(`type: pie\n${THREE}`)).toContain('M 320,162 L')
    expect(drawn(`type: donut\n${THREE}`)).not.toContain('M 320,162 L')
  })
  test.each([
    ['3, 5, 2', ['0', '2', '4', '6']],
    ['1200, 3700', ['0', '1,000', '2,000', '3,000', '4,000']],
    ['0.2, 0.9', ['0', '0.2', '0.4', '0.6', '0.8', '1']],
    ['-3, 4', ['-4', '-2', '0', '2', '4']],
  ])('the scale of [%s] is %j', (data, ticks) => {
    const svg = drawn(`series:\n  - data: [${data}]\n`, 'en-US')
    expect([...svg.matchAll(/class="chart-tick"[^>]*>([^<]+)</g)].map((one) => one[1])).toEqual(ticks)
  })
})
describe('the block a fence becomes', () => {
  test('holds the title and a key for each series, or for each slice', () => {
    const figure = figureOf(SALES)
    expect(figure).toContain('<figcaption>Two quarters</figcaption>')
    expect(count(figure, 'key')).toBe(2)
    expect(count(figureOf(THREE), 'key')).toBe(0)
    const pie = figureOf('type: pie\nlabels: [Bern, Zug]\nseries:\n  - data: [1, 2]\n')
    for (const name of ['Bern', 'Zug']) expect(pie).toContain(name)
  })
  test('a key has the colour its series is drawn in, one without a name before it or not', () => {
    const figure = figureOf('series:\n  - data: [1]\n  - title: B\n    data: [2]\n  - title: C\n    data: [3]\n')
    const inks = (pattern: RegExp) => [...figure.matchAll(pattern)].map((found) => found[1])
    expect(inks(/background: ([^"]+)"/g)).toEqual(inks(/chart-bar"[^>]* fill="([^"]+)"/g).slice(1))
  })
  test('nothing a note wrote can end an attribute or open a tag', () => {
    const series = 'series:\n  - data: [1]\n'
    expect(figureOf(`title: "</svg><script>alert(1)</script>"\n${series}`)).not.toMatch(/<script|<\/svg>a/)
    expect(figureOf(`labels: ["a\\"><b"]\n${series}`)).not.toContain('><b<')
  })
  test('is drawn in every note, in its language, and only from a chart', () => {
    const fence = (words: string, name = 'chart') => '```' + `${name}\n${words}` + '```\n'
    const words = 'series:\n  - title: Sales\n    data: [1234.5, 2000]\n'
    for (const escapeHtml of [false, true]) {
      const html = renderMarkdown(fence(words), { escapeHtml, locale: 'de', toc: true })
      expect(html).toContain('<figure class="chart"')
      expect(html).toContain('<title>Sales: 1.234,5</title>')
      expect(html).toContain('>1.000<')
      expect(html).not.toContain('<pre>')
    }
    expect(drawn(words)).toContain(`<title>Sales: ${new Intl.NumberFormat().format(1234.5)}</title>`)
    expect(renderMarkdown(fence('not a chart\n'))).toMatch(/<pre>[^]*not a chart/)
    expect(renderMarkdown(fence(words, 'yaml'))).toContain('<pre>')
  })
})
describe('numbers at the ends of what a number can be', () => {
  const DATA = [
    '0, 0',
    '1e308',
    '1.7e308, 1.7e308',
    '1e308, -1e308',
    '-1.7e308, 1',
    '1e308, 1, -5',
    '1.7976931348623157e308',
    '-1.7976931348623157e308',
    '1.7976931348623157e308, -1.7976931348623157e308',
    '-1.7e308',
    '1e300, 1e-300',
    '5e-324',
    '-5e-324',
    '5e-324, 1e-323',
    '1e-320',
  ]
  const KINDS = ['bar', 'line', 'scatter', 'pie', 'donut', 'radar', 'polar']
  test.each(KINDS.flatMap((kind) => DATA.map((data) => [kind, data] as const)))(
    '%s of [%s] holds nothing but numbers',
    (kind, data) => {
      const figure = chartFigure(`type: ${kind}\nseries:\n  - data: [${data}]\n`)
      expect(figure).toMatch(/<svg/)
      expect(figure).not.toMatch(/NaN|Infinity|∞/)
    },
  )
  test('a value is said as what it is, not as infinity', () => {
    const svg = drawn('series:\n  - data: [1e307]\n')
    expect(svg).toMatch(/<title>10(,000)+<\/title>/)
    expect(svg).not.toMatch(/<title>∞/)
  })
  test('the scale stops where numbers stop, and its lines stay on the step', () => {
    const svg = drawn('series:\n  - data: [1.7e308, -1.7e308]\n')
    const ticks = [...svg.matchAll(/class="chart-tick"[^>]*>([^<]+)</g)].map((one) => one[1])
    expect(ticks).toContain('0')
    expect(ticks.some((one) => one?.startsWith('100,000,000'))).toBe(true)
    expect(ticks.some((one) => one?.startsWith('-100,000,000'))).toBe(true)
    for (const y of svg.matchAll(/class="chart-grid"[^>]* y1="([^"]+)"/g)) {
      expect(Number(y[1])).toBeGreaterThanOrEqual(24)
      expect(Number(y[1])).toBeLessThanOrEqual(300)
    }
  })
  test('a radar at the edge keeps its rings inside the rim', () => {
    const svg = drawn('type: radar\nseries:\n  - data: [1.7e308, 1, 1]\n')
    expect(svg).not.toMatch(/NaN|Infinity/)
    const rim = 146
    for (const ring of svg.matchAll(/<polygon class="chart-grid" points="([^"]+)"/g)) {
      for (const point of (ring[1] ?? '').split(' ')) {
        const [x = 0, y = 0] = point.split(',').map(Number)
        expect(Math.hypot(x - 320, y - 162)).toBeLessThanOrEqual(rim + 1)
      }
    }
  })
  test('a number that rounds to nothing is no negative zero', () => {
    for (const data of ['-0, 5', '-0.004, 5']) {
      const svg = drawn(`series:\n  - data: [${data}]\n`)
      expect(svg).toContain('<title>0</title>')
      expect(svg).not.toContain('-0<')
    }
  })
})
