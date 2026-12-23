import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('window', {})
const calls: { command: string; args: Record<string, unknown> }[] = []
const heard = new Map<string, (event: { payload: unknown }) => void>()
let answer: Promise<void> | null = null
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  invoke: async (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args })
    if (command === 'web_open') {
      await answer
      heard.get('orden://web-painted')?.({ payload: { tab: args.tab } })
    }
    return command === 'web_place' || command === 'web_open' ? 'hollows' : undefined
  },
}))
vi.mock('../../windows/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../windows/src/api')>()),
  hearHere: (name: string, tell: (event: { payload: unknown }) => void) => {
    heard.set(name, tell)
    return Promise.resolve(() => undefined)
  },
}))
const { pages } = await import('./pages.svelte')
const { OUT_OF_THE_WAY } = await import('./placing')
const { lend, unlend } = await import('./lending')
const NOTHING = { url: null, space: null, path: null, own: null }
const SITE = 'https://a.example/'
const PANE = { x: 40, y: 0, width: 900, height: 600 }
const AWAY = { x: -OUT_OF_THE_WAY, y: -OUT_OF_THE_WAY }
const placed = () => calls.filter((one) => one.command === 'web_place').at(-1)?.args
const seen = () => calls.filter((one) => one.args.visible && (one.args.pane as typeof PANE).x === PANE.x)
await pages.show('warm', SITE, PANE)
beforeEach(() => {
  answer = null
  calls.length = 0
})
describe('a tab lent to an agent', () => {
  test('takes what its pane would tell its page: the address and space only where it has none', async () => {
    const page = pages.of('told')
    page.url = 'https://kept.example/'
    const as = { url: SITE, space: 'work', path: '/s/Work/A.url', own: 'apart' }
    await lend('told', as)
    expect(page).toMatchObject({ url: 'https://kept.example/', space: 'work', path: '/s/Work/A.url', own: 'apart' })
    page.own = null
    await lend('told', as)
    expect(page).toMatchObject({ own: null })
  })
  test('with no page is built and drawn outside the window, and is hidden once the agent is done', async () => {
    await lend('new', { ...NOTHING, url: SITE })
    expect(placed()).toMatchObject({ tab: 'new', visible: true, pane: { ...AWAY, width: 1280 } })
    expect(pages.of('new').shown).toBe(false)
    unlend('new')
    await vi.waitFor(() => expect(placed()).toMatchObject({ tab: 'new', visible: false }))
    calls.length = 0
    unlend('new')
    unlend('a-note')
    expect(calls).toEqual([])
    expect(pages.peek('a-note')).toBeUndefined()
  })
  test('left by its reader stays drawn, and never over the tab that took its place', async () => {
    await pages.show('left', SITE, PANE)
    await lend('left', NOTHING)
    expect(placed()).toMatchObject({ tab: 'left', visible: true, pane: PANE })
    calls.length = 0
    pages.hide('left')
    await vi.waitFor(() => expect(placed()).toMatchObject({ tab: 'left', visible: true, pane: AWAY }))
    expect(seen()).toEqual([])
    await pages.show('left', SITE, PANE)
    expect(placed()).toMatchObject({ tab: 'left', visible: true, pane: PANE })
  })
  test('opened by its reader and left again while it is still being built is built once, and never shown', async () => {
    let land = (): void => undefined
    answer = new Promise((go) => (land = go))
    void pages.show('slow', SITE, PANE)
    await vi.waitFor(() => expect(calls.map((one) => one.command)).toContain('web_open'))
    const lent = lend('slow', NOTHING)
    pages.hide('slow')
    land()
    await lent
    await vi.waitFor(() => expect(placed()).toMatchObject({ tab: 'slow', visible: true, pane: AWAY }))
    expect(calls.filter((one) => one.command === 'web_open')).toHaveLength(1)
    expect(seen()).toEqual([])
  })
})
