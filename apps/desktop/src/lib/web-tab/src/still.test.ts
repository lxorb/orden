import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const SITE = 'https://example.com/'
const PANE = { x: 0, y: 0, width: 800, height: 600 }
const placed: unknown[] = []
const heard = new Map<string, (said: { payload: unknown }) => void>()
let told: (list: { getEntries: () => { element: Element }[] }) => void = () => undefined
vi.stubGlobal('window', new EventTarget())
vi.stubGlobal(
  'PerformanceObserver',
  class {
    static readonly supportedEntryTypes = ['element']
    constructor(tell: typeof told) {
      told = tell
    }
    observe = () => undefined
  },
)
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'web_shot') return Promise.resolve('data:image/jpeg;base64,now')
    if (command === 'web_place') placed.push(args?.pane)
    if (command === 'web_open')
      heard.get('orden://web-tab')?.({
        payload: {
          url: SITE,
          title: '',
          back: false,
          forward: false,
          tab: args?.tab,
          load: { at: 'shown', more: false },
        },
      })
    return Promise.resolve(command === 'web_downloads' ? [] : command.startsWith('web_') ? 'hollows' : undefined)
  },
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: (name: string, tell: (said: { payload: unknown }) => void) => {
      heard.set(name, tell)
      return Promise.resolve(() => undefined)
    },
  }),
}))
const { pages } = await import('./api')

test('a page goes only once the screen shows the picture that stands in for it (lxorb/orden-issues#3460)', async () => {
  await pages.show('a', SITE, PANE)
  await settle()
  pages.of('a').shot = null
  placed.length = 0
  const shows = (tab: string) =>
    told({ getEntries: () => [{ element: { getAttribute: () => tab } as unknown as Element }] })
  const holding = pages.holdStill()
  await vi.waitFor(() => expect(pages.of('a').shot).toBe('data:image/jpeg;base64,now'))
  await settle()
  shows('another')
  await settle()
  expect(placed).toEqual([])
  shows('a')
  await holding
  expect(placed).toEqual([expect.objectContaining({ x: expect.any(Number) as number, width: PANE.width })])
  expect(placed).not.toEqual([PANE])
})
test('a page whose picture is the one already behind it goes without waiting to be told of it again (lxorb/orden-issues#3460)', async () => {
  const picture = 'data:image/jpeg;base64,now'
  await pages.letGo()
  await pages.show('a', SITE, PANE, { cut: null, shaded: { all: false, hollows: [] }, dimmed: false, frame: null })
  await settle()
  const page = pages.of('a')
  page.under = { picture, scene: '' }
  page.shot = null
  heard.get('orden://web-drew')?.({ payload: { tab: 'a', picture } })
  await vi.waitFor(() => expect(page.shot).toBe(picture))
  placed.length = 0
  void pages.holdStill()
  await vi.waitFor(() => expect(placed).toHaveLength(1))
})
