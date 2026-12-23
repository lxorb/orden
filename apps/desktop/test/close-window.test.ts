import { expect, test, vi } from 'vitest'

const closed = vi.fn(() => Promise.resolve())
let os = 'macos'
vi.mock('../src/lib/platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/api')>()),
  isDesktop: true,
  isNative: true,
  platform: () => os,
  closeWindow: closed,
}))
const { SHORTCUTS } = await import('../src/lib/shortcuts/src/api')
const { workspace } = await import('../src/lib/workspace/src/api')
await import('../src/lib/tab-strip/src/api')
const { appCommands } = await import('../src/lib/commands/src/api')
const shortcut = (id: string) => () => SHORTCUTS.find((one) => one.id === id)?.run?.({} as never)
const palette = () =>
  appCommands()
    .find((one) => one.id === 'close-window')
    ?.run()

test.each([
  ['Cmd+W closes the open note', shortcut('app.close'), 'macos', 'one', 0, 'note'],
  ['Cmd+W closes the window of a Mac once nothing is left in it', shortcut('app.close'), 'macos', null, 0, 'window'],
  ['Cmd+W closes nothing while the tabs are only put down', shortcut('app.close'), 'macos', null, 1, 'nothing'],
  ['Ctrl+W never closes the window elsewhere', shortcut('app.close'), 'windows', null, 0, 'nothing'],
  [
    'Shift and the same key closes the window with a note in it',
    shortcut('app.close-window'),
    'macos',
    'one',
    0,
    'window',
  ],
  ['and so does the command of the palette', palette, 'macos', 'one', 0, 'window'],
])('%s', async (_name, act, system, tab, putDown, goes) => {
  os = system
  closed.mockClear()
  vi.spyOn(workspace, 'activeTabId', 'get').mockReturnValue(tab)
  const note = vi.spyOn(workspace, 'closeActive').mockResolvedValue(undefined)
  const was = workspace.tabs
  workspace.tabs = Array.from({ length: putDown }, () => ({}) as never)
  await act()
  await new Promise((done) => setTimeout(done))
  workspace.tabs = was
  expect(closed).toHaveBeenCalledTimes(Number(goes === 'window'))
  if (goes !== 'nothing') expect(note).toHaveBeenCalledTimes(Number(goes === 'note'))
  vi.restoreAllMocks()
})
