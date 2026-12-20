import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
let answer: () => void = () => undefined
const picks: unknown[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command !== 'web_menu_pick') return Promise.resolve(undefined)
    picks.push(args)
    return new Promise<undefined>((done) => (answer = () => done(undefined)))
  },
}))
const { asked, readMenu } = await import('./asked.svelte')
const { pages } = await import('./pages.svelte')
const base = {
  tab: 't',
  id: 7,
  x: 10,
  y: 20,
  zoom: 1,
  link: '',
  image: '',
  media: 'none',
  selection: '',
  editable: false,
  keys: true,
  misspelled: null,
  suggestions: [],
}
for (const [name, said] of [
  ['no page under it', { ...base, tab: 'nowhere', items: [] }],
  ['a page under it but no rows', { ...base, items: [] }],
] as const) {
  test(`PROBE menu dismissed (${name}) is answered before showMenu is done`, async () => {
    picks.length = 0
    if (said.tab === 't') {
      const page = pages.of('t')
      ;(page as unknown as { sent: unknown }).sent = {
        pane: { x: 0, y: 0, width: 800, height: 600 },
        visible: true,
        away: false,
        frame: null,
        cut: null,
      }
    }
    const menu = readMenu(said)
    if (!menu) throw new Error('no menu')
    let done = false
    const showing = asked.showMenu(menu).then(() => (done = true))
    await vi.waitFor(() => expect(picks).toHaveLength(1))
    for (let i = 0; i < 10; i++) await Promise.resolve()
    const early = done
    answer()
    await showing
    console.log(`PROBE ${name}: done before answer = ${early}`)
    expect(early).toBe(false)
  })
}
