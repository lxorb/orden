import { beforeEach, describe, expect, test, vi } from 'vitest'

const right = vi.hoisted(() => ({ shows: null as string | null, closed: 0 }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    outside: (path: string) => !path.startsWith('/space/'),
    get rightShows() {
      return right.shows
    },
    showRight: (what: string) => {
      right.shows = what
    },
    closeRight: () => {
      right.shows = null
      right.closed++
    },
  },
}))
vi.mock('../../platform/src/api', () => ({
  invoke: () => Promise.resolve('/app/Scratchpad.md'),
  padsHome: () => Promise.resolve('/spaces/.orden/.pads'),
}))
const api = await import('../src/api')
beforeEach(() => {
  right.shows = null
  right.closed = 0
  api.shown.on = false
})
test('the module stands on its own the api loads with the pad, the card and the sync closed, and every call is there', () => {
  for (const one of [
    api.closeScratchpad,
    api.isScratchpad,
    api.loadScratchpadCard,
    api.pad,
    api.padTab,
    api.scratchFromDrawer,
    api.toggleScratchpad,
    api.wakeScratchpad,
  ]) {
    expect(typeof one).toBe('function')
  }
  expect(api.SCRATCHPAD).toBe('Scratchpad.md')
})
test('which file is the scratchpad the file of nobody and the note of an account, and no other of that name', async () => {
  await (await api.pad()).loose()
  expect(api.isScratchpad('/spaces/.orden/.pads/ida/Scratchpad.md')).toBe(true)
  expect(api.isScratchpad('/elsewhere/Scratchpad.md')).toBe(false)
  expect(api.isScratchpad('/app/Scratchpad.md')).toBe(true)
  expect(api.isScratchpad('/space/Scratchpad.md')).toBe(false)
  expect(api.isScratchpad('/app/Other.md')).toBe(false)
  expect(api.isScratchpad(null)).toBe(false)
  expect(api.padTab()).toBeNull()
})
describe('showing it on the right', () => {
  test('the toggle opens the side when it is hidden, and closing a hidden pad does nothing', () => {
    expect(api.shown.on).toBe(false)
    api.closeScratchpad()
    expect(right.closed).toBe(0)
    api.toggleScratchpad()
    expect(right.shows).toBe('scratchpad')
  })
  test('from the drawer it closes the side when shown and opens it when not', () => {
    right.shows = 'scratchpad'
    api.scratchFromDrawer()
    expect(right.shows).toBeNull()
    api.scratchFromDrawer()
    expect(right.shows).toBe('scratchpad')
  })
  test('its sidebar part says whether it is shown and toggles it the way the drawer does', () => {
    right.shows = 'scratchpad'
    expect(api.scratchpadPart.open?.()).toBe(true)
    api.scratchpadPart.toggle?.()
    expect(right.shows).toBeNull()
    expect(api.scratchpadPart.open?.()).toBe(false)
    api.scratchpadPart.toggle?.()
    expect(right.shows).toBe('scratchpad')
    expect(typeof api.scratchpadPart.toTab).toBe('function')
  })
})
