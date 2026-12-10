import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const asked: boolean[] = []
let refuses = false
let mac = false
let full = false
vi.mock('../../platform/src/api', async (actual) => ({
  ...(await actual<typeof import('../../platform/src/api')>()),
  isMobile: false,
  isDesktop: true,
  platform: () => (mac ? 'macos' : 'linux'),
  currentWindow: () =>
    Promise.resolve({
      isFullscreen: () => Promise.resolve(full),
      setFullscreen: (on: boolean) => {
        if (refuses) return Promise.reject(new Error('not here'))
        asked.push(on)
        full = on
        return Promise.resolve()
      },
    }),
}))
const { escapeLeaves, fullscreen, IDLE } = await import('./fullscreen.svelte')
function twoPanes(showing: { left: string | null; right: string | null } = { left: 'tab-1', right: 'tab-2' }) {
  const shown = { ...showing }
  return {
    fills: null as string | null,
    focusedId: 'left',
    shown,
    get focused() {
      return { activeTabId: this.focusedId === 'left' ? shown.left : shown.right }
    },
  }
}
let panes = twoPanes()
beforeEach(() => {
  asked.length = 0
  refuses = false
  mac = false
  full = false
  panes = twoPanes()
  vi.useFakeTimers()
})
afterEach(async () => {
  vi.useRealTimers()
  mac = false
  await fullscreen.leave()
})
describe('turning it on and off', () => {
  test('one command does both, and the window follows', async () => {
    await fullscreen.toggle(panes)
    expect(fullscreen.on).toBe(true)
    expect(asked).toEqual([true])
    await fullscreen.toggle(panes)
    expect(fullscreen.on).toBe(false)
    expect(asked).toEqual([true, false])
  })
  test('asking twice for what is already so changes nothing', async () => {
    await fullscreen.enter(panes)
    await fullscreen.enter(panes)
    expect(asked).toEqual([true])
    await fullscreen.leave()
    await fullscreen.leave()
    expect(asked).toEqual([true, false])
  })
  test('a window that refuses is not an error', async () => {
    refuses = true
    await fullscreen.enter(panes)
    expect(fullscreen.on).toBe(true)
    expect(asked).toEqual([])
  })
  test('a browser giving its full screen back gives the app back', async () => {
    const page = Object.assign(new EventTarget(), { fullscreenElement: null as object | null })
    vi.stubGlobal('document', page)
    try {
      page.fullscreenElement = {}
      await fullscreen.enter(panes)
      expect(fullscreen.on).toBe(true)
      page.fullscreenElement = null
      page.dispatchEvent(new Event('fullscreenchange'))
      await vi.waitFor(() => expect(fullscreen.on).toBe(false))
      expect(panes.fills).toBe(null)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
describe('on a Mac, as its browsers do', () => {
  test('the window goes full screen and the app stays: the bars, the sidebars, every pane', async () => {
    mac = true
    await fullscreen.toggle(panes)
    expect(fullscreen.on).toBe(true)
    expect(fullscreen.hides).toBe(false)
    expect(panes.fills).toBe(null)
    expect(asked).toEqual([true])
    await fullscreen.toggle(panes)
    expect(fullscreen.on).toBe(false)
    expect(asked).toEqual([true, false])
  })
  test('the green button is the same full screen, and the keys leave it', async () => {
    mac = true
    full = true
    fullscreen.windowIs(true)
    expect(fullscreen.on).toBe(true)
    await fullscreen.toggle(panes)
    expect(asked).toEqual([false])
    fullscreen.windowIs(false)
    expect(fullscreen.on).toBe(false)
  })
  test('a window that has nothing open goes full screen too', async () => {
    mac = true
    await fullscreen.toggle(twoPanes({ left: null, right: null }))
    expect(fullscreen.on).toBe(true)
  })
  test('the way out never shows, as there is no empty screen to find a way out of', async () => {
    mac = true
    await fullscreen.toggle(panes)
    fullscreen.stir()
    vi.advanceTimersByTime(IDLE + 10)
    expect(fullscreen.hides).toBe(false)
  })
  test('elsewhere the window saying so changes nothing', () => {
    fullscreen.windowIs(true)
    expect(fullscreen.on).toBe(false)
  })
})
describe('the way out', () => {
  test('fades once nothing has moved, and lights again when something does', async () => {
    await fullscreen.enter(panes)
    expect(fullscreen.idle).toBe(false)
    vi.advanceTimersByTime(IDLE + 10)
    expect(fullscreen.idle).toBe(true)
    fullscreen.stir()
    expect(fullscreen.idle).toBe(false)
    vi.advanceTimersByTime(IDLE + 10)
    expect(fullscreen.idle).toBe(true)
  })
  test('is not re-armed sixty times a second by a moving hand', async () => {
    await fullscreen.enter(panes)
    const start = Date.now()
    for (let step = 0; step < 20; step++) fullscreen.stir(start + step * 10)
    vi.advanceTimersByTime(IDLE + 10)
    expect(fullscreen.idle).toBe(true)
  })
  test('says nothing while the app is on screen', () => {
    fullscreen.stir()
    expect(fullscreen.idle).toBe(false)
  })
})
describe('the tab it shows', () => {
  test('is the pane being worked in alone, and every pane comes back', async () => {
    await fullscreen.enter(panes)
    expect(panes.fills).toBe('left')
    await fullscreen.leave()
    expect(panes.fills).toBe(null)
  })
  test('a window filled before is filled again after', async () => {
    panes.fills = 'left'
    await fullscreen.enter(panes)
    expect(panes.fills).toBe('left')
    await fullscreen.leave()
    expect(panes.fills).toBe('left')
  })
  test('but not once the keyboard went to another pane', async () => {
    panes.fills = 'left'
    await fullscreen.enter(panes)
    panes.focusedId = 'right'
    fullscreen.follow()
    expect(panes.fills).toBe('right')
    await fullscreen.leave()
    expect(panes.fills).toBe(null)
  })
  test('goes with the keyboard to another pane', async () => {
    await fullscreen.enter(panes)
    panes.focusedId = 'right'
    fullscreen.follow()
    expect(fullscreen.on).toBe(true)
    expect(panes.fills).toBe('right')
  })
  test('stays through another tab of the same pane, as F11 does through a tab switch', async () => {
    await fullscreen.enter(panes)
    panes.shown.left = 'tab-3'
    fullscreen.follow()
    expect(fullscreen.on).toBe(true)
    expect(panes.fills).toBe('left')
  })
  test('and the app comes back when the pane shows nothing', async () => {
    await fullscreen.enter(panes)
    panes.shown.left = null
    fullscreen.follow()
    expect(fullscreen.on).toBe(false)
    expect(panes.fills).toBe(null)
    await Promise.resolve()
    await Promise.resolve()
    expect(asked).toEqual([true, false])
  })
  test('a pane showing nothing is never put full screen', async () => {
    panes = twoPanes({ left: null, right: 'tab-2' })
    await fullscreen.enter(panes)
    expect(fullscreen.on).toBe(false)
    expect(panes.fills).toBe(null)
    expect(asked).toEqual([])
  })
  test('says nothing to panes it was not entered on', () => {
    fullscreen.follow()
    expect(panes.fills).toBe(null)
  })
})
describe('Escape', () => {
  test('in a note, or on nothing, leaves', () => {
    expect(escapeLeaves(false, { tagName: 'DIV' })).toBe(true)
    expect(escapeLeaves(false, null)).toBe(true)
  })
  test('spent by the editor, vim or a picture stepped off, does not', () => {
    expect(escapeLeaves(true, { tagName: 'DIV' })).toBe(false)
  })
  test('in a field or a shell, which read it themselves, does not', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(escapeLeaves(false, { tagName }), tagName).toBe(false)
    }
  })
  test('in a field the full screen hides, which nobody can see holds it, leaves', () => {
    const hidden = { tagName: 'INPUT', closest: () => null, checkVisibility: () => false }
    const benumbed = { tagName: 'INPUT', closest: (selector: string) => (selector.includes('[inert]') ? {} : null) }
    expect(escapeLeaves(true, hidden)).toBe(true)
    expect(escapeLeaves(true, benumbed)).toBe(true)
    expect(escapeLeaves(false, { tagName: 'INPUT', closest: () => null, checkVisibility: () => true })).toBe(false)
  })
})
describe('what is kept of it', () => {
  test('and nothing about it is written down', () => {
    const source = readFileSync(join(import.meta.dirname, './fullscreen.svelte.ts'), 'utf8')
    expect(source).not.toContain('localStorage')
    expect(source).not.toContain('persist')
  })
})
describe('the shell', () => {
  const SOURCE = fileURLToPath(new URL('../../../', import.meta.url))
  const app = readFileSync(`${SOURCE}App.svelte`, 'utf8')
  const wayOut = readFileSync(`${SOURCE}lib/surfaces/src/FullscreenLeave.svelte`, 'utf8')
  const menu = readFileSync(`${SOURCE}lib/native-menu/src/app-menu.ts`, 'utf8')
  const registry = readFileSync(`${SOURCE}lib/shortcuts/src/registry.ts`, 'utf8')
  function branches(text: string): string[] {
    const found: string[] = []
    for (const match of text.matchAll(/\{#if [^}]*(?:fullscreen|bare)[^}]*\}/g)) {
      const opening = match.index
      let depth = 1
      let at = opening + match[0].length
      while (depth > 0) {
        const next = /\{[#/]/.exec(text.slice(at))
        if (!next) throw new Error(`${match[0]} is never closed`)
        at += next.index + 2
        depth += next[0] === '{#' ? 1 : -1
      }
      found.push(text.slice(opening, at))
    }
    return found
  }
  test('the app leaves: the file list, both bars, the round button', () => {
    expect(app).toContain('const bare = $derived(fullscreen.hides || alone.on)')
    expect(app).toContain('{#if !bare}')
    expect(app).toContain('{#if hasStatusBar(workspace.active?.kind) && !bare && !filled}')
    expect(app).toContain('&& !bare}\n    <button class="fab"')
    const gone = branches(app).find((one) => one.includes('class="panels"'))
    expect(gone, 'the panels are not left out').toBeDefined()
    expect(gone).toContain('<Sidebar')
  })
  test('the document stays, and so does what it draws over itself', () => {
    for (const one of branches(app)) {
      expect(one, 'the panes are inside a full screen branch').not.toContain('<PaneTree')
    }
  })
  test('there are four ways back', () => {
    expect(app).toContain('{#await quietly(fullscreenWayOut()) then WayOut}')
    expect(wayOut).toContain('title="Leave fullscreen"')
    expect(wayOut).toContain('onclick={() => void fullscreen.leave()}')
    expect(app).toContain("if (event.key === 'Escape' && fullscreen.hides) {")
    expect(app).toContain('closeOnBack(fullscreen.hides, () => void fullscreen.leave())')
    expect(menu).toContain("run: entry('app.fullscreen')")
    expect(menu).toContain('fullscreen: () => void fullscreen.toggle(workspace.panes)')
  })
  test('is not an overlay, because nothing is drawn over the document for it', () => {
    expect(app).not.toContain('fullscreen.on ? overlays.show')
    const escape = app.indexOf('overlays.escape(event)')
    const leaving = app.indexOf("if (event.key === 'Escape' && fullscreen.hides) {")
    expect(escape).toBeGreaterThan(-1)
    expect(leaving).toBeGreaterThan(escape)
  })
  test('it is the command the keyboard already had', () => {
    expect(registry).toContain("id: 'app.fullscreen'")
    expect(registry).toContain("key: 'F11'")
    expect(menu).toContain("...keyed('app.fullscreen')")
    expect(app).toContain('fullscreen: () => void fullscreen.toggle(workspace.panes)')
  })
  test('and it keeps to the pane worked in, and is left when that shows nothing', () => {
    expect(app).toContain('$effect(() => fullscreen.follow())')
  })
  test('a web tab is its page and nothing else', () => {
    const web = readFileSync(`${SOURCE}lib/web-tab/src/WebTab.svelte`, 'utf8')
    expect(web).toContain('<div class="head" class:gone={fullscreen.hides}')
    expect(app).toContain("const wayOut = $derived(fullscreen.hides && workspace.active?.kind !== 'web')")
  })
})
