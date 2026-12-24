import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from 'svelte/server'
import { panels } from '../../session/src/api'

vi.mock('../../collab/src/api', () => ({ rooms: { present: {}, following: null } }))
const { workspace } = await import('../../workspace/src/api')
type Entry = import('../../workspace/src/api').Entry
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const { agentMarks } = await import('../../workspace/src/api')
const { chatSpaces, EXPERIMENTAL_WORD, hiddenKinds, TIME_WORD } = await import('../../gates/src/api')
const Sidebar = (await import('./Sidebar.svelte')).default
const Outline = (await import('./Outline.svelte')).default
const kit = await (await import('../../ui-kit/src/api')).outlineKit()
await (await import('../../../../test/sidebar-parts')).registerSidebarParts()
const { loadPhoneTabs, loadPhoneYou } = await import('../../phone/src/api')
const PhoneTabs = (await loadPhoneTabs()).default
const PhoneYou = (await loadPhoneYou()).default
const { edgePeek } = await import('../../ui-kit/src/api')
const { appCommands } = await import('../../commands/src/api')
type Panel = Parameters<typeof workspace.showPanel>[0]
type Device = typeof viewport.device
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.panel = null
  workspace.rightPanel = null
  workspace.right = [...panels.STARTS_RIGHT]
  workspace.lastRight = null
  hiddenKinds.change(() => [])
  chatSpaces.everywhere = false
  agentMarks.heard = false
  agentMarks.waiting = 0
  edgePeek.out = false
  open('# Head\n')
})
function open(text: string) {
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.openBlank('A note', text)
}
const side = (which: 'left' | 'right') => render(Sidebar, { props: { side: which } }).body
function drawn(panel: Panel, device: Device = 'desktop') {
  viewport.device = device
  workspace.panel = panel
  return side('left')
}
function right(panel: Panel, device: Device = 'desktop') {
  viewport.device = device
  workspace.rightPanel = panel
  return side('right')
}
const tabs = (html: string) => [...html.matchAll(/role="tab"[^>]*aria-label="([^"]+)"/g)].map(([, one]) => one ?? '')
const offers = (id: string) => appCommands().some((one) => one.id === id && !one.disabled)
describe('the panel tabs', () => {
  test('are the space on the left and the note in front on the right, and a panel moved over ends the strip there', () => {
    expect(tabs(drawn('tree'))).toEqual([])
    expect(tabs(right('outline'))).toEqual(['Outline', 'Links', 'Ask', 'Todos', 'Scratchpad'])
    workspace.movePanel('outline', 'left')
    expect(tabs(drawn('tree'))).toEqual(['Files', 'Outline'])
    expect(tabs(right('links'))).toEqual(['Links', 'Ask', 'Todos', 'Scratchpad'])
    workspace.movePanel('outline', 'right')
    expect(tabs(right('links'))).toEqual(['Links', 'Ask', 'Todos', 'Outline', 'Scratchpad'])
  })
  test('leave no empty row for a side with one panel, nor on a phone, where the bar below stands in for them', () => {
    const empty = /class="switch[^"]*"[^>]*\shidden/
    for (const device of ['phone', 'desktop'] as const) {
      expect(drawn('tree', device)).not.toContain('role="tablist"')
      expect(drawn('tree', device)).toMatch(empty)
    }
    workspace.movePanel('outline', 'left')
    for (const device of ['desktop', 'tablet'] as const) {
      expect(drawn('tree', device)).toContain('role="tablist"')
      expect(drawn('tree', device)).not.toMatch(empty)
    }
    expect(drawn('tree', 'phone')).not.toContain('role="tablist"')
    expect(drawn('tree', 'phone')).toMatch(empty)
  })
  test('hold the time tracker on the right, beside Todos, only once Settings turns it on', () => {
    hiddenKinds.change(() => [EXPERIMENTAL_WORD, TIME_WORD])
    expect(tabs(right('outline'))).toEqual(['Outline', 'Links', 'Ask', 'Todos', 'Time tracker', 'Scratchpad'])
  })
  test('show a panel only where they offer its tab: chats wait for an account', () => {
    chatSpaces.everywhere = true
    const body = drawn('chats')
    expect(body).not.toContain('aria-label="Chats"')
    expect(body).not.toContain('data-panel="chats"')
  })
  test('on a tablet the right side stays shut under a scratchpad, which floats over the page there', async () => {
    const { serveWorkspace, services } = await import('../../workspace/src/services')
    const pad = services().scratchpad
    serveWorkspace({ scratchpad: { ...pad, on: true } })
    viewport.device = 'tablet'
    const body = side('right')
    serveWorkspace({ scratchpad: pad })
    expect(body).toMatch(/class="column[^"]*\bshut\b/)
  })
  test('and the Ask tab counts the questions agents are waiting on', () => {
    agentMarks.heard = true
    agentMarks.waiting = 2
    expect(right('outline')).toMatch(/aria-label="Ask"[\s\S]*?class="count[^"]*corner[^"]*"[^>]*>\s*2\s*</)
  })
})
describe('the Outline', () => {
  const outline = () => render(Outline, { props: { shown: true, kit, name: String } }).body
  test('ends on a Footnotes group, a row a footnote', () => {
    open('# Head\n\nA claim[^1] and another[^two].\n\n[^1]: the first\n\n[^two]: the second\n')
    const html = outline()
    expect(html).toContain('the first')
    expect(html).toMatch(/notes-head[^>]*aria-expanded="true"[^>]*>\s*Footnotes[\s\S]*?class="count[^"]*">2</)
  })
  test('stays a tab beside a note with neither, and says it has no headings', () => {
    open('Words, and nothing else.\n')
    expect(tabs(right('outline'))).toContain('Outline')
    expect(outline()).toContain('No headings')
  })
})
test('a panel about one note can be held on it, by its button and the palette, where two notes can be open', () => {
  const held = (panel: Panel, device?: Device) => [
    drawn(panel, device).includes('Stay on this note'),
    offers('hold-panel'),
  ]
  for (const panel of ['outline', 'links'] as const) {
    expect(held(panel), panel).toEqual([true, true])
    for (const device of ['phone', 'tablet'] as const) expect(held(panel, device), panel).toEqual([false, false])
  }
  for (const panel of ['tree', 'search', 'ask'] as const) expect(held(panel), panel).toEqual([false, false])
})
test('the space in the header wears its mark in front of its name', () => {
  workspace.changeSpaces(() => [
    { id: 'work', name: 'Work', root: '/work' },
    { id: 'play', name: 'Play', root: '/play' },
  ])
  workspace.applyIcon('/work', '📓')
  workspace.applyIcon('/play', '🚀')
  workspace.activeSpaceId = 'work'
  const html = drawn('tree')
  expect(html).toMatch(/class="orden-badge[^"]*"[^>]*>[\s\S]{0,300}📓/)
  expect(html.indexOf('📓')).toBeLessThan(html.indexOf('orden-row-label'))
})
describe('a shut side', () => {
  test('keeps its panel behind a closed column nothing can reach, until it is open', () => {
    const shut = /class="column[^"]*\bshut\b[^"]*"[^>]*\binert\b/
    expect(drawn('outline')).not.toMatch(shut)
    workspace.closePanel()
    expect(side('left')).toMatch(shut)
    expect(side('left')).toContain('<aside')
  })
  test('the window’s edge that keeps the peek out is cut from a web page with it, and a sidebar floating shut is not', () => {
    const aside = () => /<aside[^>]*>/.exec(side('left'))?.[0] ?? ''
    edgePeek.out = true
    expect(aside()).toContain('data-covers="edge"')
    edgePeek.out = false
    expect(aside()).not.toContain('data-covers="edge"')
  })
  test('on the right is built on the panel it would open on, never the file list', () => {
    expect(side('right')).toContain(`data-panel="${workspace.nextRight}"`)
    expect(side('right')).not.toContain('data-panel="tree"')
  })
  test('is not built on the panel the other side has open, while an open side draws its own whatever the other shows', () => {
    workspace.lastRight = 'outline'
    workspace.panel = 'outline'
    expect(side('right')).toContain('data-panel=')
    expect(side('right')).not.toContain('data-panel="outline"')
    expect(right('outline')).toContain('data-panel="outline"')
  })
})
test.each(['phone', 'tablet'] as const)(
  'the AI panel is nowhere on a %s, also where a desktop left it open',
  (device) => {
    const found = (on: Device) => {
      const tab = tabs(right('outline', on)).includes('Ask')
      workspace.rightPanel = null
      workspace.showPanel('ask')
      const asked = workspace.rightPanel
      workspace.rightPanel = 'ask'
      workspace.lastRight = 'ask'
      return [tab, asked, workspace.offers('ask'), workspace.openOn('right'), offers('ask-panel')]
    }
    expect(found('desktop')).toEqual([true, 'ask', true, 'ask', true])
    expect(found(device)).toEqual([false, null, false, null, false])
    expect(workspace.nextRight).not.toBe('ask')
  },
)
describe('a phone screen', () => {
  function bar(panel: Panel) {
    viewport.device = 'phone'
    workspace.panel = panel
    const html = render(PhoneTabs).body
    return {
      tabs: [...html.matchAll(/data-tab="([a-z]+)"/g)].map(([, one]) => one ?? ''),
      on: /<button[^>]*aria-current="page"[^>]*data-tab="([a-z]+)"/.exec(html)?.[1] ?? null,
      plus: html.includes('aria-label="New note"'),
    }
  }
  test('has a bar of tabs, and the new note button on the notes alone', () => {
    const all = ['tree', 'tasks', 'search']
    expect(bar('tree')).toEqual({ tabs: all, on: 'tree', plus: true })
    expect(bar('tasks')).toEqual({ tabs: all, on: 'tasks', plus: false })
    expect(bar('search')).toEqual({ tabs: all, on: 'search', plus: false })
  })
  test('shows tasks full screen on the left, where a desktop keeps them on the right', () => {
    viewport.device = 'phone'
    workspace.showPanel('tasks')
    expect([workspace.panel, workspace.rightPanel]).toEqual(['tasks', null])
    viewport.device = 'desktop'
    workspace.panel = null
    workspace.showPanel('tasks')
    expect([workspace.panel, workspace.rightPanel]).toEqual([null, 'tasks'])
  })
  test('comes back from a note to the tab it was opened from, where a desktop opens the files', () => {
    for (const [device, back] of [
      ['phone', 'search'],
      ['desktop', 'tree'],
    ] as const) {
      viewport.device = device
      workspace.showPanel('search')
      workspace.closePanel()
      workspace.toggleSidebar()
      expect(workspace.panel, device).toBe(back)
      workspace.closePanel()
    }
  })
  test("holds the reader's own button in its head, where a desktop and a tablet keep a foot", () => {
    expect(drawn('tree', 'phone')).not.toContain('data-region="foot"')
    for (const device of ['desktop', 'tablet'] as const) {
      expect(drawn('tree', device), device).toContain('data-region="foot"')
    }
    const you = render(PhoneYou).body
    expect(you).toContain('data-phone-you')
    expect(you).toContain('aria-label="Settings"')
    expect(you).not.toContain('aria-haspopup')
  })
})
test('a bookmarked heading is named by its words, not the markdown it is written in', async () => {
  const Bookmarks = (await import('./Bookmarks.svelte')).default
  const entry = (path: string, children: Entry[] = []) => ({
    name: path.split('/').pop() ?? path,
    path,
    is_dir: children.length > 0,
    modified: 0,
    created: 0,
    children,
  })
  workspace.bookmarks.put('/space', [
    { kind: 'heading', path: 'Gym.md', text: '3a. [Lateral Raise Machine](https://example.com/raise)' },
  ])
  const tree = workspace.tree
  workspace.tree = entry('/space', [entry('/space/Gym.md')])
  const { headingWords } = await import('@orden/markdown/escapes')
  const html = render(Bookmarks, { props: { onsearch: () => undefined, nameOf: headingWords } }).body
  workspace.bookmarks.put('/space', [])
  workspace.tree = tree
  expect(html).toContain('3a. Lateral Raise Machine')
  expect(html).not.toContain('](https://')
})
