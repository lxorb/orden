import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { beforeEach, expect, test, vi } from 'vitest'
import { changesIn } from '../../../../test/changes'
vi.stubGlobal('localStorage', memoryStorage())
const readOnly = new SpaceRoles()

const files = new Map<string, string>()
const written: string[] = []
vi.mock('../../file-writes/src/api', () => changesIn(files, written))
vi.mock('../../workspace/src/api', () => ({ workspace: {} }))
const lockedPaths = new Set<string>()
vi.mock('../../page-lock/src/api', () => ({
  pageLock: { state: (path: string) => (lockedPaths.has(path) ? 'locked' : null) },
}))
const { keepPage, keepNow } = await import('./keep')
const { SAVE_AT_MOST, SAVE_DELAY } = await import('../../platform/src/backoff')
const { settleUp, written: landed } = await import('../../parting/src/api')
const PATH = '/Notes/Svelte docs.url'
const FILE =
  '[InternetShortcut]\r\nURL=https://svelte.dev/docs\r\n' +
  'Title=Svelte docs\r\nOrden-Added=2026-09-12T08:30:00.000Z\r\n'
function kept(url: string, icon: string | null = null, path = PATH): void {
  keepPage({ path, text: () => files.get(path) ?? '', url, icon })
}
const said = () => files.get(PATH) ?? ''
beforeEach(async () => {
  keepNow(PATH)
  await landed()
  files.clear()
  files.set(PATH, FILE)
  written.length = 0
  readOnly.clear()
  lockedPaths.clear()
  vi.useFakeTimers()
})
test('writes the page the reading got to, and keeps where the note points', async () => {
  kept('https://svelte.dev/docs/svelte/what-are-runes', 'https://svelte.dev/favicon.png')
  await vi.advanceTimersByTimeAsync(SAVE_DELAY - 50)
  expect(written).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(100)
  expect(written).toHaveLength(1)
  expect(said()).toContain('URL=https://svelte.dev/docs/svelte/what-are-runes')
  expect(said()).toContain('Orden-Home=https://svelte.dev/docs')
  expect(said()).toContain('Orden-Icon=https://svelte.dev/favicon.png')
  expect(said()).toContain('Title=Svelte docs')
  expect(said()).toContain('Orden-Added=2026-09-12T08:30:00.000Z')
})
test('a shut protected shortcut is left as it is', async () => {
  const { protection } = await import('../../protect/src/api')
  const locked = vi.spyOn(protection, 'locked').mockReturnValue(true)
  kept('https://svelte.dev/shut')
  await vi.advanceTimersByTimeAsync(2500)
  locked.mockRestore()
  expect(written).toHaveLength(0)
})
test('a page that moves twice in a moment is one write', async () => {
  kept('https://svelte.dev/a')
  await vi.advanceTimersByTimeAsync(200)
  kept('https://svelte.dev/b')
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(1)
  expect(said()).toContain('URL=https://svelte.dev/b')
})
test('a page that leaves and comes back in a moment leaves the file as it was', async () => {
  kept('https://svelte.dev/login?next=/docs')
  await vi.advanceTimersByTimeAsync(200)
  kept('https://svelte.dev/docs')
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(0)
})
test('the home already in the file is the home that stays', async () => {
  const moved =
    '[InternetShortcut]\r\nURL=https://svelte.dev/docs/one\r\n' +
    'Title=Svelte docs\r\nOrden-Added=2026-09-12T08:30:00.000Z\r\n' +
    'Orden-Home=https://svelte.dev/docs\r\n'
  files.set(PATH, moved)
  kept('https://svelte.dev/docs/two')
  await vi.advanceTimersByTimeAsync(2500)
  expect(said()).toContain('URL=https://svelte.dev/docs/two')
  expect(said()).toContain('Orden-Home=https://svelte.dev/docs')
})
test('a page that has not moved is not written', async () => {
  kept('https://svelte.dev/docs')
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(0)
})
test('an address that is not the web is never written', async () => {
  kept('file:///C:/notes')
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(0)
})
test('a choice made while a write is waiting is in the file the write makes', async () => {
  kept('https://svelte.dev/docs/svelte/runes')
  files.set(PATH, `${FILE}Orden-Data=0123456789abcdef\r\n`)
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(1)
  expect(said()).toContain('Orden-Data=0123456789abcdef')
  expect(said()).toContain('URL=https://svelte.dev/docs/svelte/runes')
})
test('a mark already held as a picture is not written over on its own', async () => {
  files.set(PATH, `${FILE}Orden-Icon=data:image/png;base64,AAAA\r\n`)
  kept('https://svelte.dev/docs', 'data:image/png;base64,BBBB')
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(0)
  kept('https://svelte.dev/docs/svelte/runes', 'data:image/png;base64,BBBB')
  await vi.advanceTimersByTimeAsync(2500)
  expect(said()).toContain('Orden-Icon=data:image/png;base64,BBBB')
})
test('a reading that never settles is written at the longest wait a note has', async () => {
  for (let step = 0; step < 12; step++) {
    kept(`https://svelte.dev/page-${step}`)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY / 2)
  }
  expect(written.length).toBeGreaterThanOrEqual(1)
  expect(written.length).toBeLessThanOrEqual(Math.ceil((12 * SAVE_DELAY) / 2 / SAVE_AT_MOST) + 1)
})
test('the window going writes what is waiting, and waits for it', async () => {
  kept('https://svelte.dev/docs/kit')
  expect(written).toHaveLength(0)
  settleUp()
  await landed()
  expect(said()).toContain('URL=https://svelte.dev/docs/kit')
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(1)
})
test('leaving the tab writes what is waiting for its note', async () => {
  kept('https://svelte.dev/docs/cli')
  keepNow(PATH)
  await vi.waitFor(() => expect(said()).toContain('URL=https://svelte.dev/docs/cli'))
})
test('a .webloc keeps its plist, with nothing in it changed but the address', async () => {
  const path = '/Notes/Docs.webloc'
  const plist = (url: string) =>
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n' +
    `\t<key>Name</key>\n\t<string>Docs</string>\n\t<key>URL</key>\n\t<string>${url}</string>\n` +
    '</dict>\n</plist>\n'
  files.set(path, plist('https://svelte.dev/'))
  kept('https://svelte.dev/', 'https://svelte.dev/favicon.png', path)
  keepNow(path)
  await vi.advanceTimersByTimeAsync(0)
  expect(written).toHaveLength(0)
  kept('https://svelte.dev/docs?a=1&b=2', 'https://svelte.dev/favicon.png', path)
  keepNow(path)
  await vi.advanceTimersByTimeAsync(0)
  expect(files.get(path)).toBe(plist('https://svelte.dev/docs?a=1&amp;b=2'))
})
test('a note in a space shared to be read is never written', async () => {
  readOnly.add(PATH)
  kept('https://svelte.dev/docs/kit')
  kept('https://svelte.dev/docs/kit', 'https://svelte.dev/favicon.png')
  await vi.advanceTimersByTimeAsync(SAVE_AT_MOST * 2)
  keepNow(PATH)
  settleUp()
  await landed()
  expect(said()).toBe(FILE)
})
test('a locked page is read anywhere and its file still names the page it was locked on (#1947)', async () => {
  lockedPaths.add(PATH)
  kept('https://svelte.dev/docs/kit')
  kept('https://elsewhere.example/')
  await vi.advanceTimersByTimeAsync(SAVE_AT_MOST * 2)
  keepNow(PATH)
  settleUp()
  await landed()
  expect(said()).toBe(FILE)
})
test('a write that was waiting when the page was locked is never made (#1947)', async () => {
  kept('https://svelte.dev/docs/kit')
  lockedPaths.add(PATH)
  await vi.advanceTimersByTimeAsync(SAVE_AT_MOST * 2)
  keepNow(PATH)
  expect(written).toEqual([])
})
test('unlocked again, the file follows the reading as before (#1947)', async () => {
  lockedPaths.add(PATH)
  kept('https://svelte.dev/docs/kit')
  await vi.advanceTimersByTimeAsync(2500)
  expect(written).toHaveLength(0)
  lockedPaths.delete(PATH)
  kept('https://svelte.dev/docs/kit')
  await vi.advanceTimersByTimeAsync(2500)
  expect(said()).toContain('URL=https://svelte.dev/docs/kit')
})
