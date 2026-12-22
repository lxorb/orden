import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { SOURCE } from './files'

const read = (name: string) => readFileSync(`${SOURCE}${name}`, 'utf8')
function componentsWith(glyph: string): string[] {
  const found: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.svelte') && readFileSync(path, 'utf8').includes(glyph)) {
        found.push(path.slice(SOURCE.length).replace(/\\/g, '/'))
      }
    }
  }
  walk(SOURCE)
  return found.sort()
}
const titlebar = read('lib/titlebar/src/Titlebar.svelte')
const sidebar = read('lib/sidebar/src/Sidebar.svelte')
const toggle = read('lib/titlebar/src/SidebarToggle.svelte')
const PANEL = '<rect x="1" y="2.5" width="12" height="9" rx="1.5" />'
describe('the button that opens the file list', () => {
  test('is one component, drawn once', () => {
    expect(toggle).toContain(PANEL)
    expect(toggle).toContain("'Hide left sidebar'")
    for (const [name, text] of [
      ['lib/titlebar/src/Titlebar.svelte', titlebar],
      ['lib/sidebar/src/Sidebar.svelte', sidebar],
    ] as const) {
      expect(text, `${name} draws the glyph again`).not.toContain(PANEL)
      expect(text, `${name} uses the component`).toContain('<SidebarToggle')
    }
  })
  test('is not in the bar while there is nothing to list', () => {
    expect(titlebar).toMatch(/\{#if !listless\}\s*<SidebarToggle \/>/)
    expect(titlebar).toContain('!workspace.spaces.length && !workspace.tabs.length')
  })
  test("the bar's start steps in by a glyph's margin while its button is not there", () => {
    const style = titlebar.slice(titlebar.indexOf('<style>')).replace(/\s+/g, ' ')
    expect(style).toContain('padding-inline-start: calc(var(--inset-left) + (var(--row-height) - var(--icon-lg)) / 2);')
    expect(style).toContain(
      ":global([data-touch]) header:has(> :global([data-side-toggle='left'])) { padding-inline-start: var(--inset-left); }",
    )
  })
  test('is said and not shown only on a phone, where a swipe pulls the list out', () => {
    expect(sidebar).toContain('<SidebarToggle unseen={phoneTabs && swipeOpens()} />')
    expect(read('App.svelte')).toContain('if (!host || !swipeOpens()) return')
    expect(toggle).toContain('class:orden-said={unseen && !keyed}')
  })
  test('and nothing else anywhere draws one', () => {
    const others = componentsWith(PANEL).filter((name) => name !== 'lib/titlebar/src/SidebarToggle.svelte')
    expect(others, `these draw the sidebar glyph again: ${others.join(', ')}`).toEqual([])
  })
  test('says which way it is in words rather than by redrawing itself', () => {
    expect(toggle).toContain('aria-pressed={open}')
    expect(toggle).toContain("'Hide left sidebar'")
    expect(toggle).toContain("'Show left sidebar'")
    expect(toggle).toContain("'Hide right sidebar'")
    expect(toggle).toContain("'Show right sidebar'")
    const style = toggle.slice(toggle.indexOf('<style>'))
    for (const shifting of [/\.edge[^}]*transform:/, /\.edge[^}]*opacity:/, /\.edge[^}]*display:/]) {
      expect(style, `the edge is drawn one way: ${shifting.source}`).not.toMatch(shifting)
    }
  })
  test('is in the head of a drawer, and of a sidebar standing open', () => {
    const squeezed = sidebar.replace(/\s+/g, ' ')
    expect(squeezed).toContain(
      '{#if viewport.drawer || !shut} <SidebarToggle unseen={phoneTabs && swipeOpens()} /> {/if}',
    )
    expect(titlebar.replace(/\s+/g, ' ')).toContain('{#if !sideHolds} {@render leftToggle()}')
    expect(squeezed).toContain('{#if side === \'left\'} <div class="head"')
  })
})
describe("the sides' buttons on a desktop", () => {
  test('are in the bar, shown, and never in the sides but a tablet drawer that covers the bar', () => {
    const squeezed = titlebar.replace(/\s+/g, ' ')
    expect(squeezed).toContain('{:else} <SidebarToggle side="right" /> {/if}')
    expect(squeezed).toContain('{#if viewport.touch} {#if workspace.right.length} <SidebarToggle side="right" /> {/if}')
    expect(sidebar.match(/<SidebarToggle side="right"/g)).toHaveLength(1)
    expect(sidebar.replace(/\s+/g, ' ')).toContain(
      "{#if side === 'right' && viewport.drawer && viewport.device === 'tablet'} <SidebarToggle side=\"right\" />",
    )
    expect(sidebar).toContain("if (viewport.touch || side === 'right') return")
  })
  test('have no setting that moves them', () => {
    for (const text of [titlebar, sidebar, read('lib/settings/src/appearance-pane.ts')]) {
      expect(text).not.toMatch(/sideToggles|side-toggles/)
    }
  })
})
describe('the menu of the whole app', () => {
  test('is in no bar, on a desktop or on a phone', () => {
    expect(titlebar).not.toContain('AppMenu')
    expect(titlebar).not.toContain('menu.show')
    expect(componentsWith('<AppMenu ')).toEqual([])
  })
})
describe('the search button', () => {
  test('opens the palette, says its key on the tooltip, and is in both bars and the sidebar', () => {
    expect(titlebar).toContain("<SearchButton tip={shortcuts.tip('Search', 'app.palette')} onclick={onpalette} />")
    expect(sidebar).toContain("<SearchButton field tip={shortcuts.tip('Search', 'app.palette')} onclick={onpalette} />")
    expect(titlebar.match(/\{@render searchGlyph\(\)\}/g) ?? []).toHaveLength(2)
  })
})
