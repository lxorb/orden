import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const asked: boolean[] = []
let refuses = false
let mac = false
let full = false
let deaf = false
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
        if (deaf) return Promise.resolve()
        full = on
        fullscreen.windowIs(on)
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
  deaf = false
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
  test('a window that refuses is shown as it stands', async () => {
    mac = true
    refuses = true
    await fullscreen.toggle(panes)
    expect(fullscreen.on).toBe(false)
  })
  test('a window that does not do what it was asked is shown as it stands', async () => {
    mac = true
    deaf = true
    await fullscreen.toggle(panes)
    expect(asked).toEqual([true])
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
    await vi.waitFor(() => expect(asked).toEqual([true, false]))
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
