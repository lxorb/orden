import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { added, emptyPages } from '@orden/markdown/pages'
import { type CanvasNode, emptyCanvas, type PageNode, writeCanvas } from '@orden/markdown/canvas'

const Canvas = (await import('../../src/lib/canvas/src/Canvas.svelte')).default
const Pages = (await import('../../src/lib/pages/src/Pages.svelte')).default
const { NoteDoc, Tab } = await import('../../src/lib/documents/src/api')
const TOKENS = readFileSync(join(import.meta.dirname, '../../../../packages/themes/src/tokens.css'), 'utf8')
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.hasPointerCapture = () => false
let close: (() => void) | undefined
afterEach(() => {
  vi.restoreAllMocks()
  close?.()
  close = undefined
  document.body.replaceChildren()
  delete document.documentElement.dataset.theme
})
const words = (id: string, x: number, y: number, bare = true): CanvasNode => ({
  id,
  type: 'text',
  text: id,
  ...(bare ? { bare: true as const } : {}),
  x,
  y,
  width: 160,
  height: 40,
})
function shown(kind: 'canvas' | 'pages', text: string) {
  const name = kind === 'canvas' ? 'Board.canvas' : 'Reading.pages'
  const note = new NoteDoc({ kind, path: `/space/${name}`, name, text, dirty: false }, () => undefined)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
  const tab = new Tab(note, 'pane')
  tab.camera = { x: 0, y: 0, scale: 1 }
  document.documentElement.dataset.theme = 'dark'
  const target = document.body.appendChild(document.createElement('div'))
  const view = mount(kind === 'canvas' ? Canvas : Pages, { target, props: { tab, focused: true } })
  close = () => void unmount(view, { outro: false })
  flushSync()
  const theme = (id: string) => {
    const node = target.querySelector<HTMLElement>(`.node[data-id="${id}"]`)
    if (!node) throw new Error(`no card ${id}`)
    return node.dataset.theme ?? null
  }
  return theme
}
function token(scheme: 'light' | 'dark', name: string): string {
  const block = TOKENS.split(scheme === 'light' ? "[data-theme='light'] {" : "[data-theme='dark'] {").at(1) ?? ''
  return new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(block)?.[1] ?? ''
}
const channel = (value: number) => {
  const part = value / 255
  return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
}
const luminance = (hex: string) => {
  const value = Number.parseInt(hex.slice(1), 16)
  return 0.2126 * channel((value >> 16) & 255) + 0.7152 * channel((value >> 8) & 255) + 0.0722 * channel(value & 255)
}
const onWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05)
describe('words without a card of their own, in dark mode', () => {
  test('read on white paper only in the light ink, which the dark ink does not', () => {
    expect(onWhite(token('light', '--text'))).toBeGreaterThan(7)
    expect(onWhite(token('dark', '--text'))).toBeLessThan(1.5)
  })
  test('on a PDF page of a page note take the light ink of paper; on a blank page, the window’s', () => {
    const one = emptyPages('a4')
    const two = added(one, one.nodes[0]!.id).canvas
    const [paper, blank] = two.nodes.filter((node): node is PageNode => node.type === 'page')
    const nodes = [
      ...two.nodes.map((node) => (node.id === paper!.id ? { ...paper!, file: 'Reading.pdf', page: 1 } : node)),
      words('on-paper', paper!.x + 40, paper!.y + 40),
      words('card-on-paper', paper!.x + 40, paper!.y + 200, false),
      words('on-blank', blank!.x + 40, blank!.y + 40),
    ]
    const theme = shown('pages', writeCanvas({ ...two, nodes }))
    expect(theme('on-paper')).toBe('light')
    expect(theme('card-on-paper')).toBeNull()
    expect(theme('on-blank')).toBeNull()
  })
  test('on a PDF card of a canvas take the light ink of paper; on the plane or a picture, the window’s', () => {
    const nodes: CanvasNode[] = [
      { id: 'pdf', type: 'file', file: 'Reading.pdf', x: 0, y: 0, width: 300, height: 400 },
      { id: 'sky', type: 'file', file: 'sky.png', x: 400, y: 0, width: 300, height: 400 },
      words('on-pdf', 40, 40),
      words('on-sky', 440, 40),
      words('on-plane', 40, 480),
    ]
    const theme = shown('canvas', writeCanvas({ ...emptyCanvas(), nodes }))
    expect(theme('on-pdf')).toBe('light')
    expect(theme('on-sky')).toBeNull()
    expect(theme('on-plane')).toBeNull()
  })
})
