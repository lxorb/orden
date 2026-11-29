// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import type { CanvasNode } from '@orden/markdown/canvas'

vi.mock('../../link-index/src/api', () => ({
  links: {
    version: 1,
    index: (path: string | null) => ({ notes: [], path, read: () => Promise.resolve(null) }),
    targetOf: () => null,
    fileFor: () => null,
  },
}))
vi.mock('../../modes/src/api', () => ({ choices: { exportAppearance: 'light' } }))
const { readCanvas } = await import('@orden/markdown/canvas')
const { inkOnPaper, isPaper, onPaper, paperInk, paperPalette, strokeOnPaper } = await import('./ground')
const { canvasSvg } = await import('./picture')
const { paletteOf } = await import('./palette')
const TOKENS = readFileSync(join(import.meta.dirname, '../../../../../../packages/themes/src/tokens.css'), 'utf8')
const sheet = document.createElement('style')
beforeAll(() => {
  sheet.textContent = TOKENS
  document.head.append(sheet)
})
afterAll(() => sheet.remove())
const channel = (value: number) => {
  const part = value / 255
  return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
}
function luminance(hex: string): number {
  const value = Number.parseInt(hex.replace('#', ''), 16)
  return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255)
}
const contrast = (one: string, other: string) => {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}
const at = (id: string, x: number, y: number, bare = true): CanvasNode => ({
  id,
  type: 'text',
  text: id,
  ...(bare ? { bare: true as const } : {}),
  x,
  y,
  width: 100,
  height: 40,
})
const pdfPage: CanvasNode = {
  id: 'p1',
  type: 'page',
  paper: 'a4',
  pattern: 'blank',
  file: 'Reading.pdf',
  page: 1,
  x: 0,
  y: 0,
  width: 600,
  height: 800,
}
const blankPage: CanvasNode = {
  id: 'p2',
  type: 'page',
  paper: 'a4',
  pattern: 'blank',
  x: 0,
  y: 900,
  width: 600,
  height: 800,
}
const pdfCard: CanvasNode = {
  id: 'f',
  type: 'file',
  file: 'Reading.pdf#page=2',
  x: 1000,
  y: 0,
  width: 300,
  height: 400,
}
const picture: CanvasNode = { id: 'i', type: 'file', file: 'sky.png', x: 1500, y: 0, width: 300, height: 400 }
const shape: CanvasNode = { id: 's', type: 'shape', shape: 'rect', x: 100, y: 100, width: 100, height: 40 }
describe('the ground under words without a card', () => {
  const nodes = [pdfPage, blankPage, pdfCard, picture]
  const papers = nodes.filter(isPaper)
  test('is paper on a PDF page of a page note and on a PDF card of a canvas, and on nothing else', () => {
    expect(papers.map((one) => one.id)).toEqual(['p1', 'f'])
    expect(onPaper(at('a', 100, 100), papers)).toBe(true)
    expect(onPaper(at('b', 1100, 100), papers)).toBe(true)
    expect(onPaper(at('c', 100, 1000), papers)).toBe(false)
    expect(onPaper(at('d', 1600, 100), papers)).toBe(false)
    expect(onPaper(at('e', 3000, 100), papers)).toBe(false)
  })
  test('matters to bare words and shapes, which have no paper of their own, and not to a card with its own', () => {
    expect(onPaper(at('a', 100, 100, false), papers)).toBe(false)
    expect(onPaper(shape, papers)).toBe(true)
  })
})
describe('bare words drawn in the dark', () => {
  const plane = () =>
    readCanvas(
      JSON.stringify({
        nodes: [
          { id: 'f', type: 'file', file: 'Reading.pdf', x: 0, y: 0, width: 400, height: 500 },
          { id: 'on', type: 'text', text: 'on the paper', bare: true, x: 100, y: 100, width: 200, height: 40 },
          { id: 'off', type: 'text', text: 'on the plane', bare: true, x: 600, y: 100, width: 200, height: 40 },
        ],
        edges: [],
      }),
    )
  const fills = (svg: string) =>
    Object.fromEntries(
      [
        ...svg.matchAll(
          /<text font-size="[^"]+" fill="([^"]+)"( paint-order="stroke" stroke="([^"]+)")?[^>]*>(.*?)<\/text>/g,
        ),
      ].map((match) => [match[4]?.replace(/<[^>]+>/g, '') ?? '', { fill: match[1], halo: match[3] }]),
    )
  test('take the ink of the paper on a PDF, dark on white, and the window’s ink elsewhere', () => {
    const dark = paletteOf('dark')
    const light = paletteOf('light')
    expect(dark.text).toBe('#dde2ea')
    expect(light.text).toBe('#1a1d23')
    const drawn = fills(canvasSvg(plane(), dark, null, null, true))
    expect(drawn['on the paper']?.fill).toBe(light.text)
    expect(drawn['on the plane']?.fill).toBe(dark.text)
    expect(contrast(drawn['on the paper']?.fill ?? '', '#ffffff')).toBeGreaterThan(4.5)
    expect(contrast(dark.text ?? '', '#ffffff')).toBeLessThan(1.5)
  })
  test('carry a halo of their own ground, so a picture under them never swallows them', () => {
    const drawn = fills(canvasSvg(plane(), paletteOf('dark'), null, null, true))
    expect(drawn['on the paper']?.halo).toBe(paperPalette().bg)
    expect(drawn['on the plane']?.halo).toBe('#0e1013')
    const html = canvasSvg(plane(), paletteOf('dark'), null, null, false)
    expect(html).toMatch(/style="color:#1a1d23;text-shadow:0 0 2px #ffffff/)
    expect(html).toMatch(/style="color:#dde2ea;text-shadow:0 0 2px #0e1013/)
  })
})
describe('the default ink of a pen, written in the dark', () => {
  const stroke = (id: string, x: number, y: number, color = 'ink') => ({
    id,
    tool: 'pen' as const,
    color,
    size: 2,
    points: [0, 1, 2, 3].map((step) => ({ x: x + step * 10, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: step })),
  })
  const papers = [pdfPage, blankPage, pdfCard, picture].filter(isPaper)
  test('is the paper’s ink on a PDF, dark on white, whatever the window’s theme', () => {
    const ink = paperInk(papers)
    expect(ink).toBe(paletteOf('light').ink)
    expect(contrast(ink ?? '', '#ffffff')).toBeGreaterThan(4.5)
    expect(contrast(paletteOf('dark').ink ?? '', '#ffffff')).toBeLessThan(1.5)
    const [shown] = inkOnPaper([stroke('on', 100, 100)], papers, ink)
    expect(shown?.color).toBe(ink)
  })
  test('follows the theme off the paper, on a blank page and over a picture', () => {
    const strokes = [stroke('plane', 3000, 100), stroke('blank', 100, 1000), stroke('picture', 1600, 100)]
    expect(inkOnPaper(strokes, papers, paperInk(papers))).toBe(strokes)
  })
  test('goes by where the middle of the stroke is', () => {
    expect(strokeOnPaper(stroke('edge', 570, 100), papers)).toBe(true)
    expect(strokeOnPaper(stroke('over', 590, 100), papers)).toBe(false)
  })
  test('leaves a colour the writer chose as it is', () => {
    const chosen = [stroke('red', 100, 100, '#ff0000'), stroke('preset', 100, 200, '1')]
    expect(inkOnPaper(chosen, papers, paperInk(papers))).toBe(chosen)
  })
  test('changes only what is shown, never the stroke that is kept, and shows the same stroke each time', () => {
    const kept = [stroke('on', 100, 100)]
    const ink = paperInk(papers)
    const first = inkOnPaper(kept, papers, ink)
    expect(kept[0]?.color).toBe('ink')
    expect(inkOnPaper(kept, papers, ink)[0]).toBe(first[0])
  })
  test('is drawn that way into a picture of the canvas too', () => {
    const plane = {
      ...readCanvas(
        JSON.stringify({
          nodes: [{ id: 'f', type: 'file', file: 'Reading.pdf', x: 0, y: 0, width: 400, height: 500 }],
          edges: [],
        }),
      ),
      ink: [stroke('on', 100, 100), stroke('off', 900, 100)],
    }
    const svg = canvasSvg(plane, paletteOf('dark'), null, null, true)
    const fills = [...svg.matchAll(/<path d="[^"]+" fill="([^"]+)" fill-opacity/g)].map((match) => match[1])
    expect(fills).toEqual([paletteOf('light').ink, paletteOf('dark').ink])
  })
})
