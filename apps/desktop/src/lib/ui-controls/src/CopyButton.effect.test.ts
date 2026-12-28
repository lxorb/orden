import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { said } from '../../ui-kit/src/api'
import { CopyButton } from './api'

let shown: Record<string, unknown> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  vi.unstubAllGlobals()
})
async function pressed(copy: string | (() => Promise<boolean>)): Promise<HTMLButtonElement> {
  shown = mount(CopyButton, { target: document.body, props: { copy } })
  flushSync()
  const button = document.querySelector<HTMLButtonElement>('.orden-copy')!
  button.click()
  await settle()
  return button
}
test('ticks once the words are on the clipboard, until its motion ends', async () => {
  const writeText = vi.fn(() => Promise.resolve())
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const button = await pressed('words')
  expect(writeText).toHaveBeenCalledWith('words')
  expect(button.classList).toContain('is-copied')
  expect(said.words).toBe('Copied')
  button.dispatchEvent(new Event('animationend'))
  expect(button.classList).not.toContain('is-copied')
})
test.each([
  ['the clipboard refuses', 'words'],
  ['what it asks says no', () => Promise.resolve(false)],
])('does not tick when %s', async (_when, copy) => {
  vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } })
  expect((await pressed(copy)).classList).not.toContain('is-copied')
})
