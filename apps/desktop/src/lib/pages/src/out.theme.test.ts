// @vitest-environment jsdom
import { EVERYWHERE } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { added, emptyPages } from '@orden/markdown/pages'
import type { Canvas, CanvasNode, PageNode } from '@orden/markdown/canvas'

vi.mock('../../platform/src/bytes', () => ({ fileBytes: () => Promise.resolve(null) }))
const layout = vi.hoisted(() => ({ schemes: new Map<string, string>() }))
vi.mock('./laid', () => ({
  laidOut: (cards: { id: string }[], _context: unknown, schemeOf: (card: { id: string }) => string = () => 'light') => {
    for (const card of cards) layout.schemes.set(card.id, schemeOf(card))
    return Promise.resolve(new Map())
  },
  localFaces: () => '',
}))
vi.mock('../../pdf/src/raster', () => ({
  svgToPng: () => Promise.resolve(null),
  cssColour: (colour: string) => colour,
  sharpness: (_width: number, _height: number, wanted: number) => wanted,
  paperPicture: () => Promise.resolve(null),
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    version: 1,
    index: (path: string | null) => ({ notes: [], path, read: () => Promise.resolve(null) }),
    targetOf: () => null,
  },
}))
const { laidOf, pageSvg } = await import('./out')
const { paperPalette } = await import('../../plane/src/api')
const DARK = { text: '#dde2ea', surface: '#14171c', bg: '#0e1013', line: '#2f3641', dot: '#2b323d' }
function note(): Canvas {
  const one = emptyPages()
  const two = added(one, one.nodes[0]!.id).canvas
  const [a, b] = two.nodes.filter((node): node is PageNode => node.type === 'page')
  const paper = { ...a!, file: 'Reading.pdf', page: 1 }
  const words = (id: string, page: PageNode): CanvasNode => ({
    id,
    type: 'text',
    text: id,
    bare: true,
    x: page.x + 40,
    y: page.y + 40,
    width: 220,
    height: 60,
  })
  return {
    ...two,
    nodes: [
      ...two.nodes.map((node) => (node.id === a!.id ? paper : node)),
      words('on-paper', paper),
      words('on-blank', b!),
    ],
  }
}
const pages = (canvas: Canvas) => canvas.nodes.filter((node): node is PageNode => node.type === 'page')
const out = (canvas: Canvas, scheme?: 'light' | 'dark' | 'app') => ({
  canvas,
  palette: scheme ? DARK : {},
  reach: EVERYWHERE,
  name: 'P',
  path: '/s/P.pages',
  root: '/s',
  ...(scheme ? { scheme } : {}),
})
const colourOf = (svg: string, words: string) =>
  new RegExp(`style="color:([^;]+);[^"]*"[^>]*>(?:<[^>]+>)*${words}`).exec(svg)?.[1]
const groundOf = (svg: string) => /<rect width="[\d.]+" height="[\d.]+" fill="([^"]+)"\/>/.exec(svg)?.[1]
describe('a notebook drawn in the dark, as the reader sees it', () => {
  test('keeps a PDF page white and its bare words in the dark ink of paper', () => {
    const canvas = note()
    const [paper] = pages(canvas)
    const svg = pageSvg(out(canvas, 'dark'), paper!, 1)
    expect(groundOf(svg)).toBe('#ffffff')
    expect(colourOf(svg, 'on-paper')).toBe(paperPalette().text)
    expect(colourOf(svg, 'on-paper')).not.toBe(DARK.text)
  })
  test('draws a blank page in the window’s dark surface, its bare words in the window’s light ink', () => {
    const canvas = note()
    const [, blank] = pages(canvas)
    const svg = pageSvg(out(canvas, 'dark'), blank!, 2)
    expect(groundOf(svg)).toBe(DARK.surface)
    expect(colourOf(svg, 'on-blank')).toBe(DARK.text)
  })
  test('sets each card’s words in the scheme of its own ground', async () => {
    layout.schemes.clear()
    await laidOf(out(note(), 'dark'))
    expect(Object.fromEntries(layout.schemes)).toEqual({ 'on-paper': 'light', 'on-blank': 'dark' })
    layout.schemes.clear()
    await laidOf(out(note(), 'app'))
    expect(Object.fromEntries(layout.schemes)).toEqual({ 'on-paper': 'light', 'on-blank': 'app' })
  })
})
describe('a notebook saved out', () => {
  test('stays white paper with dark words, whatever the window shows', async () => {
    const canvas = note()
    const [, blank] = pages(canvas)
    const svg = pageSvg(out(canvas), blank!, 2)
    expect(groundOf(svg)).toBe('#ffffff')
    layout.schemes.clear()
    await laidOf(out(note()))
    expect(Object.fromEntries(layout.schemes)).toEqual({ 'on-paper': 'light', 'on-blank': 'light' })
  })
})
