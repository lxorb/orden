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
const { isPaper, onPaper, paperPalette } = await import('./ground')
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
