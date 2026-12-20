import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

interface Call {
  command: string
  args: Record<string, unknown>
}
const calls: Call[] = []
vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('window', {})
vi.stubGlobal('requestAnimationFrame', (go: () => void) => setTimeout(go, 0))
vi.stubGlobal(
  'Image',
  class {
    naturalWidth = 1600
    naturalHeight = 1200
    decode = () => Promise.resolve()
  },
)
let building: (() => void) | null = null
let placeLate = 0
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  invoke: async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {} })
    if (command === 'web_look') throw new Error('that page said nothing')
    if (command === 'web_place') {
      if (placeLate) await new Promise((go) => setTimeout(go, placeLate))
      return false
    }
    if (command !== 'web_open') return undefined
    await new Promise<void>((go) => (building = go))
    heard.get('orden://web-painted')?.({ payload: { tab: args?.tab, url: args?.url } })
    return false
  },
}))
const heard = new Map<string, (event: { payload: unknown }) => void>()
vi.mock('../../windows/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../windows/src/api')>()),
  hearHere: (name: string, tell: (event: { payload: unknown }) => void) => {
    heard.set(name, tell)
    return Promise.resolve(() => undefined)
  },
}))
const { pages } = await import('./pages.svelte')
await Promise.all([
  import('./web-data.svelte').then((one) => one.webData.merged()),
  import('./permissions.svelte'),
  import('./keys'),
  import('./downloads.svelte'),
  import('./heard'),
])
const SITE = 'https://example.com/'
const PANE = { x: 0, y: 0, width: 800, height: 600 }
const PATIENCE = { timeout: 10_000, interval: 1 }
function asked(): Promise<() => void> {
  return vi.waitFor(() => {
    if (!building) throw new Error('no page was ever asked for')
    return building
  }, PATIENCE)
}
async function settle(): Promise<void> {
  for (let turns = 0; turns < 5; turns += 1) await new Promise<void>((go) => setTimeout(go, 0))
}
beforeEach(async () => {
  pages.keepOnly([])
  await vi.waitFor(() => expect(pages.each()).toEqual([]), PATIENCE)
  await settle()
  calls.length = 0
  building = null
  localStorage.clear()
})
for (const late of [0, 50]) {
  test(`a note turned apart while its page is on its way is moved once it arrives, web_place answering in ${late} ms`, async () => {
    placeLate = late
    const shown = pages.show('a', SITE, PANE)
    const first = await asked()
    building = null
    void pages.rehouse('a', '3f9a0c17e2b4d685', 'kept apart')
    first()
    await shown
    await new Promise((go) => setTimeout(go, 200))
    if (building) (building as () => void)()
    await new Promise((go) => setTimeout(go, 200))
    await settle()
    const opened = calls.filter((one) => one.command === 'web_open')
    console.log(`PROBE late=${late}`, calls.map((one) => one.command).join(' '), 'live', pages.of('a').live)
    expect(opened.map((one) => (one.args.profile as { store: unknown }).store)).toEqual([null, 'note_3f9a0c17e2b4d685'])
    expect(pages.of('a').live).toBe(true)
  })
}
