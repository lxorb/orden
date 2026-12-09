import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { followHref, openOutside } from './open-link'
import { gateNote } from './notices.svelte'
import { viewport } from '../../ui-kit/src/viewport.svelte'
import { workspace } from './workspace.svelte'

const PLAIN = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false }
const PRESSES = [
  ['a click', PLAIN],
  ['Ctrl+click', { ...PLAIN, ctrlKey: true }],
  ['a middle click', { ...PLAIN, button: 1 }],
] as const
const CANNOT = 'This link can’t be opened'
const was = viewport.device
let pages: string[] = []
let outside: string[] = []
beforeEach(() => {
  pages = []
  outside = []
  viewport.device = 'desktop'
  vi.spyOn(workspace, 'openPage').mockImplementation((url) => {
    pages.push(url)
    return 'tab'
  })
  vi.stubGlobal('window', { open: (url: string) => void outside.push(url) })
})
afterEach(() => {
  gateNote.dismiss()
  viewport.device = was
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
describe.each(PRESSES)('%s', (_, press) => {
  test('opens a link with a colon too many as the page it means', () => {
    followHref('https:://wikipedia.com/', press)
    expect(pages).toEqual(['https://wikipedia.com/'])
  })
  test.each(['https://:80', 'file:///etc/passwd', 'javascript:alert(1)', 'orden://open?path=x'])(
    'on %j says it cannot be opened',
    async (href) => {
      followHref(href, press)
      await vi.waitFor(() => expect(gateNote.said).toBe(CANNOT))
      expect([pages, outside]).toEqual([[], []])
    },
  )
})
describe('the system browser', () => {
  test('is given the same page', async () => {
    await openOutside('https:://wikipedia.com/')
    expect(outside).toEqual(['https://wikipedia.com/'])
    expect(gateNote.said).toBeNull()
  })
  test('that refuses a link is said', async () => {
    vi.stubGlobal('window', {
      open: () => {
        throw new Error('refused')
      },
    })
    await openOutside('https://wikipedia.com/')
    expect(gateNote.said).toBe(CANNOT)
  })
})
