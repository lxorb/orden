import { describe, expect, test, vi } from 'vitest'
import { readCanvas } from '@orden/markdown/canvas'
import { indexed } from './indexed'
import table from './note-table.json'
import { scanCanvas } from './scan-canvas'
import { scanNote, scanShortcut } from './scan-note'

const said = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(said)
  if (typeof value !== 'object' || value === null) return value
  const says = ([key, one]: [string, unknown]) =>
    key !== 'stamp' && one !== null && one !== false && !(Array.isArray(one) && !one.length)
  return Object.fromEntries(
    Object.entries(value)
      .filter(says)
      .map(([key, one]) => [key, said(one)]),
  )
}
test.each(table as [string, string, object][])('%s is read by the table of both engines: %j', (path, body, is) => {
  expect(said(indexed(path, body, { size: 0, mtime: 0, ctime: 0 }))).toEqual({ path, ...is })
})
describe('reading a canvas for the index', () => {
  const card = (id: string, more: object) => ({ id, x: 0, y: 0, width: 1, height: 1, ...more })
  test('reads the cards and the icon of a plane without reading its ink', () => {
    const ink = Array.from({ length: 10_000 }, (_, one) => ({
      id: `s${one}`,
      tool: 'pen',
      color: 'ink',
      size: 3,
      points: Array.from({ length: 60 }, (_, at) => Math.round((one + at) * 13.7) / 10),
    }))
    const plane = JSON.stringify({
      nodes: [
        card('a', { type: 'file', file: 'Plan.md', subpath: '#Later' }),
        card('b', { type: 'text', text: 'a card with [[words]]' }),
      ],
      edges: [],
      orden: { version: 1, icon: 'rocket', iconColor: 'violet', ink },
    })
    const parse = vi.spyOn(JSON, 'parse')
    const read = scanCanvas('Board.canvas', plane)
    const parsed = parse.mock.calls.reduce((sum, [text]) => sum + text.length, 0)
    parse.mockRestore()
    expect(parsed).toBeLessThan(plane.length / 1000)
    const whole = readCanvas(plane)
    expect(read.icon).toBe(whole.icon)
    expect(read.iconColor).toBe(whole.iconColor)
    expect(read.links.map((link) => [link.target, link.heading])).toEqual([['/Plan.md', 'Later']])
  })
  test('stops at the icon of a plane in the order this app writes one', () => {
    const cards = '"nodes":[{"id":"a","type":"file","x":0,"y":0,"width":1,"height":1,"file":"Plan.md"}]'
    const orden = '"orden":{"version":1,"icon":"rocket","iconColor":"violet","ink":[[[['
    const read = scanCanvas('Board.canvas', `{${cards},"edges":[],${orden}`)
    expect(read.icon).toBe('rocket')
    expect(read.iconColor).toBe('violet')
    expect(read.links.map((link) => link.target)).toEqual(['/Plan.md'])
  })
})
describe('reading a website for the index', () => {
  const url = '[InternetShortcut]\nURL=https://svelte.dev/docs\nOrden-Icon=https://svelte.dev/favicon.png\n'
  test('carries the favicon out of its Orden-Icon key', () => {
    const site = scanShortcut('Reading/Svelte docs.url', url)
    expect(site.name).toBe('Svelte docs.url')
    expect(site.favicon).toBe('https://svelte.dev/favicon.png')
    expect(site.address).toBe('https://svelte.dev/docs')
    expect(site.url).toBeNull()
    expect(site.icon).toBeNull()
    expect(site.links).toEqual([])
  })
  test('and the plain globe where there is no mark yet', () => {
    const bare = scanShortcut('A.url', '[InternetShortcut]\nURL=https://a.example/\n')
    expect(bare.favicon).toBeNull()
    expect(scanShortcut('A.webloc', '<plist><dict></dict></plist>').favicon).toBeNull()
  })
  test('and where a .webloc points, and nothing for a note or a canvas', () => {
    const webloc = '<plist><dict><key>URL</key><string>https://a.example/?x=1&amp;y=2</string>'
    expect(scanShortcut('A.webloc', `${webloc}</dict></plist>`).address).toBe('https://a.example/?x=1&y=2')
    expect(scanNote('Plan.md', '# Plan').address).toBeNull()
    expect(scanCanvas('Board.canvas', '{}').address).toBeNull()
  })
})
