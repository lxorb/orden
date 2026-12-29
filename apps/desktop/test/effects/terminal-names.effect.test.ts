import { tabKindLoaded } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { stripIs } from './strip-width'
import { titling, typing } from './terminal'
import { answering, calls, place as target, prints, spawns } from './terminal-machine'

let front: string | null = null
answering({
  terminal_shells: () => [
    { id: 'pwsh', name: 'PowerShell' },
    { id: 'cmd', name: 'Command Prompt' },
  ],
  pty_program: () => front,
})
stripIs(900)
const { workspace } = await import('../../src/lib/workspace/src/api')
const { readSpec, writeSpec } = await import('../../src/lib/terminal/src/spec')
const { sessionOf } = await import('../../src/lib/terminal/src/sessions.svelte')
const { tabMenu } = await import('../../src/lib/tab-strip/src/menu')
const { renameTerminal } = await import('../../src/lib/terminal/src/rename')
const Tabs = (await import('../../src/lib/tab-strip/src/Tabs.svelte')).default
await import('../../src/lib/tab-strip/src/TabNameField.svelte')
await import('../../src/lib/terminal/src/TerminalMark.svelte')
await import('../../src/lib/tab-strip/src/ops')
await import('../../src/lib/features')
await tabKindLoaded('terminal')
let shown: ReturnType<typeof mount> | null = null
beforeEach(() => {
  front = null
})
afterEach(() => {
  if (shown) void unmount(shown, { outro: false })
  shown = null
})
function terminal() {
  const words = writeSpec({ shell: 'pwsh', folder: 'C:\\work', key: 'k', name: null })
  workspace.openUnsaved('terminal', words, 'PowerShell')
  const tab = workspace.tabs.at(-1)
  if (!tab) throw new Error('no terminal')
  return tab
}
async function strip() {
  const tab = terminal()
  shown = mount(Tabs, { target, props: { paneId: workspace.panes.focusedId } })
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector<HTMLElement>('.tab')?.style.width).not.toBe('')
  })
  return tab
}
const pick = () => target.querySelector<HTMLElement>('.pick')
const label = () => target.querySelector('.label')?.textContent
const field = () => target.querySelector<HTMLInputElement>('input.field')
async function fieldUp(): Promise<HTMLInputElement> {
  await vi.waitFor(() => {
    flushSync()
    expect(field()).not.toBeNull()
  })
  const up = field()
  if (!up) throw new Error('no field')
  return up
}
function typeIn(input: HTMLInputElement, words: string, key = 'Enter') {
  input.value = words
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}
test('a double click names a terminal in the strip, and an empty name gives it back', async () => {
  const tab = await strip()
  expect(label()).toBe('PowerShell')
  pick()?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  const input = await fieldUp()
  expect(input.value).toBe('PowerShell')
  typeIn(input, 'api server')
  await vi.waitFor(() => expect(tab.shown).toBe('api server'))
  flushSync()
  expect(field()).toBeNull()
  expect(label()).toBe('api server')
  expect(readSpec(tab.doc)?.name).toBe('api server')
  pick()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
  typeIn(await fieldUp(), '')
  await vi.waitFor(() => expect(tab.shown).toBe('PowerShell'))
  expect(readSpec(tab.doc)?.name).toBeNull()
})
test('Escape leaves the name as it was, and the menu offers the same field', async () => {
  const tab = await strip()
  const rename = tabMenu(tab, tab.paneId).find((row) => row !== null && 'label' in row && row.label === 'Rename') as
    { run: () => void } | undefined
  expect(rename).toBeDefined()
  rename?.run()
  typeIn(await fieldUp(), 'never', 'Escape')
  expect(field()).toBeNull()
  expect(tab.shown).toBe('PowerShell')
  expect(readSpec(tab.doc)?.name).toBeNull()
})
test('a name comes back with the tab', async () => {
  const tab = terminal()
  await renameTerminal(tab, 'builds')
  workspace.close(tab.id)
  expect(workspace.tabs).toHaveLength(0)
  await workspace.reopenClosed()
  const back = workspace.tabs.at(-1)
  expect(back?.shown).toBe('builds')
  expect(readSpec(back?.doc ?? '')?.name).toBe('builds')
})
test('the tab says what runs in it, the title its program set, and the shell again after', async () => {
  const tab = terminal()
  const place = document.createElement('div')
  document.body.append(place)
  await sessionOf(tab).attach(place, false)
  await vi.waitFor(() => expect(spawns()).not.toHaveLength(0))
  await vi.waitFor(() => expect(tab.shown).toBe('PowerShell, work'))
  await titling('C:\\Program Files\\PowerShell\\7\\pwsh.exe')
  flushSync()
  expect(tab.shown).toBe('PowerShell, work')
  front = 'claude'
  typing('claude\r')
  await vi.waitFor(() => expect(tab.shown).toBe('claude, work'))
  expect(tab.running?.program).toBe('claude')
  await titling('⠐ Fix the parser')
  await vi.waitFor(() => expect(tab.shown).toBe('Fix the parser'))
  await renameTerminal(tab, 'mine')
  await titling('✳ Fix the parser')
  await vi.waitFor(() => expect(tab.shown).toBe('mine'))
  await renameTerminal(tab, '')
  await vi.waitFor(() => expect(tab.shown).toBe('Fix the parser'))
  front = null
  prints('\x1b]133;A\x07PS C:\\work> ')
  await vi.waitFor(() => expect(tab.shown).toBe('PowerShell, work'))
  expect(tab.running?.program).toBeNull()
  expect(calls('pty_program').length).toBeLessThanOrEqual(2)
  place.remove()
})
