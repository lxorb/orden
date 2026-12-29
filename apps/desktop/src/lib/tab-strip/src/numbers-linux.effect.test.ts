import { expect, test, vi } from 'vitest'

vi.mock('../../platform/src/api', () => ({ isDesktop: true }))
const focus = vi.hoisted(() => ({ changed: (_payload: boolean): void => undefined }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onFocusChanged: (then: (event: { payload: boolean }) => void) => {
      focus.changed = (payload) => then({ payload })
      return Promise.resolve(() => undefined)
    },
  }),
}))
vi.mock('../../ui-kit/src/api', () => ({ viewport: { touch: false } }))
vi.mock('../../shortcuts/src/api', () => ({ shortcuts: { keyFor: () => null, platform: 'linux' } }))
vi.mock('../../workspace/src/api', () => ({
  essentials: () => Promise.resolve({ openEssential: () => undefined }),
  tabOverview: { open: false },
  workspace: { panes: { focusedId: 'pane' }, activeTabId: null, tabs: [], tabsIn: () => [] },
}))
vi.mock('./letters.svelte', () => ({ essentialLetters: { pathOf: () => null } }))
vi.stubGlobal('CSS', { escape: (text: string) => text })
let drawing = false
vi.stubGlobal('requestAnimationFrame', (then: FrameRequestCallback) => {
  if (drawing) return 1
  drawing = true
  then(0)
  drawing = false
  return 1
})
const { numbers } = await import('./numbers.svelte')
test('the numbers stay while Alt is held over a page, and go with the window', async () => {
  const tile = document.createElement('button')
  tile.dataset.essentialLetter = 'N'
  tile.getBoundingClientRect = () => ({ left: 10, right: 40, top: 10, bottom: 40, width: 30 }) as DOMRect
  document.body.append(tile)
  dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', altKey: true }))
  dispatchEvent(new FocusEvent('blur'))
  expect(numbers.worn).toHaveLength(1)
  await vi.waitFor(() => {
    focus.changed(false)
    expect(numbers.worn).toEqual([])
  })
})
