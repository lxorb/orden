import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const ran = vi.hoisted(() => [] as string[])
vi.mock('@orden/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orden/contracts')>()),
  runCommand: (id: string) => {
    ran.push(id)
    return Promise.resolve(true)
  },
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
}))
const { hiddenKinds, KINDS_KEY, EXPERIMENTAL_WORD, EXPLORER_WORD } = await import('../../gates/src/api')
const { workspace } = await import('../../workspace/src/api')
const { runEntry } = await import('./registry')
function explorer(on: boolean) {
  localStorage.setItem(KINDS_KEY, JSON.stringify(on ? [EXPERIMENTAL_WORD, EXPLORER_WORD] : [EXPERIMENTAL_WORD]))
  hiddenKinds.restore()
}
function flip(kind: string | null) {
  const tab = (kind ? { id: 'one', kind } : null) as unknown as typeof workspace.active
  vi.spyOn(workspace, 'active', 'get').mockReturnValue(tab)
  return runEntry('tab.flip', { palette: () => undefined, fullscreen: () => undefined })
}
beforeEach(() => {
  ran.length = 0
  localStorage.clear()
  vi.restoreAllMocks()
})
test('a terminal turns into the file explorer and back, and any other tab is left alone', () => {
  explorer(true)
  expect(flip('terminal')).toBe(true)
  for (const kind of ['explorer', 'note', null]) flip(kind)
  expect(ran).toEqual(['terminal.turn', 'explorer.turn'])
})
test('a command runs nothing while what it belongs to is turned off', () => {
  explorer(false)
  expect(flip('terminal')).toBe(false)
  expect(ran).toEqual([])
})
