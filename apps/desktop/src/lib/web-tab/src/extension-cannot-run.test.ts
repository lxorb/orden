import { render } from 'svelte/server'
import { expect, test, vi } from 'vitest'
import type { Extension } from './extensions.svelte'

const asked: { command: string; args: Record<string, unknown> | undefined }[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args?: Record<string, unknown>) => {
    asked.push({ command, args })
    return Promise.resolve(undefined)
  },
}))
const { extensions, NOT_WORKING, pinnedOf } = await import('./extensions.svelte')
const WebExtensions = (await import('./WebExtensions.svelte')).default
const ExtensionRows = (await import('./ExtensionRows.svelte')).default
const OLD = 'It uses an old format this browser no longer runs'
const one = (id: string, name: string, cannotRun: string | null = null): Extension => ({
  id,
  name,
  cannotRun,
  store: 'chrome',
  version: '1.0',
  enabled: true,
  pinned: true,
  picture: null,
  popup: 'popup.html',
  options: null,
  action: true,
  permissions: [],
  problem: null,
  gaps: null,
})
test('it is not working, says why, offers only Remove, and has no button in the bar', () => {
  extensions.list = [one('a', 'uBlock Origin', OLD), one('b', 'Proton Pass')]
  const bubble = render(WebExtensions, { props: { right: 0, onpress: () => undefined, onclose: () => undefined } }).body
  const settings = render(ExtensionRows).body
  for (const html of [bubble, settings]) {
    expect(html).toContain(NOT_WORKING)
    expect(html).toContain(OLD)
    expect(html.match(/>\s*Remove\s*</g)?.length ?? 0).toBeGreaterThanOrEqual(1)
  }
  expect((bubble.match(/aria-label="(Pin|Unpin)"/g) ?? []).length).toBe(1)
  expect(settings).not.toContain('Turn uBlock Origin on or off')
  expect(pinnedOf(extensions.list).map((each) => each.id)).toEqual(['b'])
  extensions.list = []
})
test('its Remove takes it out, and its popup never opens', async () => {
  extensions.list = [one('a', 'uBlock Origin', OLD)]
  extensions.open('a', 't1')
  expect(extensions.popped).toBeNull()
  asked.length = 0
  await extensions.remove('a')
  expect(asked.map((each) => each.command)).toEqual(['extensions_remove'])
  expect(asked[0]?.args).toEqual({ id: 'a' })
  expect(extensions.list).toEqual([])
})
