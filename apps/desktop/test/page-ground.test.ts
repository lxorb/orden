import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { wallpaperCss } from '@orden/themes/wallpaper'
import { describe, expect, test } from 'vitest'
import { tabSurfaces } from '../src/lib/surfaces/src/api'

const LIB = join(import.meta.dirname, '../src/lib')
const read = (path: string) => readFileSync(join(LIB, path), 'utf8')
const PANE = read('pane-tree/src/Pane.svelte')
const PAGES: Record<string, string | null> = {
  sharedFolder: 'spaces/src/SharedFolder.svelte',
  graph: 'graph-view/src/Graph.svelte',
  canvas: 'canvas/src/Canvas.svelte',
  pages: 'pages/src/Pages.svelte',
  pdf: 'pages/src/Pages.svelte',
  web: null,
  terminal: 'terminal/src/TerminalTab.svelte',
  todos: 'tasks-views/src/TodosBoard.svelte',
  view: 'views/src/ViewTab.svelte',
  channel: 'chats-client/src/view/ChatTab.svelte',
  chat: 'ai-sidebar/src/ChatPanel.svelte',
  explorer: 'explorer/src/ExplorerTab.svelte',
  pass: 'pass-ui/src/PassTab.svelte',
  settings: 'settings/src/SettingsPanel.svelte',
  time: 'time/src/TimeTab.svelte',
  import: 'import/src/ImportTab.svelte',
  reading: 'reading/src/Reading.svelte',
}
const INNER: Record<string, string[]> = { 'views/src/ViewTab.svelte': ['views/src/ViewFrame.svelte'] }
const THINGS_ON_THE_PAGE: Record<string, string[]> = {
  'canvas/src/Canvas.svelte': ['.port', '.port.aiming.loose', '.handle', '.turn'],
  'terminal/src/TerminalTab.svelte': ['.bar'],
  'tasks-views/src/TodosBoard.svelte': ['.column'],
  'ai-sidebar/src/ChatPanel.svelte': ['.shelf'],
  'settings/src/SettingsPanel.svelte': [
    '.half',
    '.half .side',
    '.pane .shortcut-group h3',
    '.sheet.phone .bar',
    '.sheet.phone .search',
    '.sheet.phone .rows',
    '.sheet.phone .pane .shortcut-group h3',
    '.sheet.phone .pane :global(.card)',
  ],
  'time/src/TimeTab.svelte': ['.imported'],
}
function shownByPane(): string[] {
  const start = PANE.indexOf('{#snippet own(')
  const own = PANE.slice(start, PANE.indexOf('{/snippet}', start))
  expect(own).toContain('{@render surface(tabSurfaces[as], one, here)}')
  return [...own.matchAll(/surface\((\w+),/g)].map((hit) => hit[1] ?? '').concat(Object.keys(tabSurfaces))
}
function rules(source: string): { selector: string; body: string }[] {
  const style = /<style>([\s\S]*)<\/style>/.exec(source)?.[1] ?? ''
  return [...style.matchAll(/\n {2}([^\n{}@][^{}]*?) \{([^{}]*)\}/g)].map((hit) => ({
    selector: (hit[1] ?? '').replace(/\s+/g, ' ').trim(),
    body: hit[2] ?? '',
  }))
}
function rootClass(source: string): string | null {
  const markup = source
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style>[\s\S]*<\/style>/g, '')
    .replace(/\{#snippet[\s\S]*?\{\/snippet\}/g, '')
  return /<(?:div|section|main|article)\b[^>]*?\sclass="([\w-]+)/.exec(markup)?.[1] ?? null
}
const BARE = /background(?:-color)?:\s*var\(--(?:bg|surface)\)/
describe('every page a pane shows', () => {
  test('is known here, so none is missed when a new kind of tab comes', () => {
    const shown = shownByPane()
    expect(shown.length).toBeGreaterThan(10)
    for (const name of shown) expect(Object.keys(PAGES), name).toContain(name)
  })
  test('takes its ground from the one page token, never a solid colour of its own', () => {
    for (const path of Object.values(PAGES)) {
      if (!path) continue
      for (const file of [path, ...(INNER[path] ?? [])]) {
        const source = read(file)
        const root = rootClass(source)
        const allowed = THINGS_ON_THE_PAGE[file] ?? []
        for (const rule of rules(source)) {
          if (!BARE.test(rule.body)) continue
          expect(allowed, `${file}: ${rule.selector} paints its own ground`).toContain(rule.selector)
        }
        const own = rules(source).filter(
          (rule) => root && rule.selector === `.${root}` && rule.body.includes('background:'),
        )
        for (const rule of own) expect(rule.body, `${file}: .${root}`).toMatch(/background: (none|var\(--page-ground,)/)
      }
    }
  })
  test('lies on the pane, whose ground is the theme’s background at the Wallpaper theme’s tint', () => {
    expect(PANE).toMatch(/\.pane \{[^}]*background: var\(--content-ground, var\(--bg\)\);/)
    expect(wallpaperCss).toContain('--content-ground: color-mix(in srgb, var(--bg) var(--content-alpha), transparent);')
    expect(wallpaperCss).toContain('--page-ground: transparent;')
  })
  test('in the overview, a window’s face is a pane too', () => {
    for (const file of ['overview/src/WindowFace.svelte', 'overview/src/Offstage.svelte']) {
      expect(read(file), file).toContain('background: var(--content-ground, var(--bg));')
      expect(read(file), file).not.toMatch(BARE)
    }
  })
})
