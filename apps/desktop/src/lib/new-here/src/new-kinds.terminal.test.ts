import { providePort } from '@orden/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const opened: (string | undefined)[] = []
vi.mock('../../platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
}))
const shownPicker: (string | undefined)[] = []
providePort('terminal.making', {
  open: (shell) => {
    opened.push(shell)
    return Promise.resolve()
  },
  shells: (open) =>
    Promise.resolve([
      { label: 'PowerShell', icon: [], checked: true, run: () => open('pwsh') },
      { label: 'Ubuntu', icon: [], run: () => open('wsl:Ubuntu') },
    ]),
  warm: () => Promise.resolve(),
  pickHost: (pane) => {
    shownPicker.push(pane)
    return Promise.resolve()
  },
  online: () => Promise.resolve(),
})
const { kindLines, newKinds, offeredKinds } = await import('./new-kinds')
const { EXPERIMENTAL_WORD, EXPLORER_WORD, hiddenKinds, PASS_WORD } = await import('../../gates/src/api')
hiddenKinds.change(() => [EXPERIMENTAL_WORD, EXPLORER_WORD, PASS_WORD])
const terminalKind = () => newKinds().find((one) => one.kind === 'terminal')
const { workspace } = await import('../../workspace/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
afterEach(() => {
  opened.length = 0
  vi.restoreAllMocks()
})
describe('a terminal, as a kind a new tab can be', () => {
  test('starts the terminals, with Remote and Online after it', () => {
    expect(kindLines(newKinds()).map((line) => line.map((one) => one.kind))).toEqual([
      ['note', 'canvas', 'pages'],
      ['terminal', 'remote', 'online'],
      ['web', 'private'],
      ['explorer', 'pass'],
    ])
  })
  test('is left out, with Remote and Online, once Note types turns them off, the explorer staying', () => {
    const was = hiddenKinds.hidden
    hiddenKinds.change(() => [...was, 'terminal', 'remote', 'online'])
    try {
      expect(kindLines(offeredKinds()).map((line) => line.map((one) => one.kind))).toEqual([
        ['note', 'canvas', 'pages'],
        ['web', 'private'],
        ['explorer', 'pass'],
      ])
    } finally {
      hiddenKinds.change(() => was)
    }
  })
  test('each kind answers a letter of its own', () => {
    const letters = newKinds().map((one) => one.letter)
    expect(new Set(letters).size).toBe(letters.length)
  })
  test('whatever the window’s width', () => {
    const was = viewport.device
    viewport.device = 'phone'
    expect(newKinds().some((one) => one.kind === 'terminal')).toBe(true)
    viewport.device = was
  })
  test('makes the default shell when pressed, in the pane that asked', () => {
    const focused = vi.spyOn(workspace, 'focusPane').mockImplementation(() => undefined)
    terminalKind()?.make('a-pane')
    expect(opened).toEqual([undefined])
    expect(focused).toHaveBeenCalledWith('a-pane')
  })
  test('and any other shell a chevron away', async () => {
    const more = terminalKind()?.others
    expect(more).toBeDefined()
    const others = more ? await more() : []
    expect(others.map((one) => one?.label)).toEqual(['PowerShell', 'Ubuntu'])
    const ubuntu = others[1]
    if (ubuntu) ubuntu.run()
    expect(opened).toEqual(['wsl:Ubuntu'])
  })
})
test('Remote opens the host picker for the pane that asked', async () => {
  newKinds()
    .find((one) => one.kind === 'remote')
    ?.make('a-pane')
  await vi.waitFor(() => expect(shownPicker).toEqual(['a-pane']))
  expect(opened).toEqual([])
})
