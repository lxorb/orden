import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { elapse } from './settle'

const asked: string[] = []
vi.mock('../../src/lib/platform/src/api', async (actual) => ({
  ...(await actual<typeof import('../../src/lib/platform/src/api')>()),
  isDesktop: true,
  platform: () => 'macos',
  invoke: (command: string) => {
    asked.push(command)
    return Promise.resolve(command === 'pty_busy' ? true : undefined)
  },
}))
const { quitAsked, holdToQuit, holding } = await import('../../src/lib/quitting/src/api')
const { sessions } = await import('../../src/lib/terminal/src/running')
const { workspace } = await import('../../src/lib/workspace/src/api')
type Tab = import('../../src/lib/workspace/src/api').Tab

test('a quit goes on at once, with a busy terminal open and nothing asked', async () => {
  const was = workspace.tabs
  sessions.set('a', { runningPty: 'pty-a' } as never)
  workspace.tabs = [{ id: 'a', kind: 'terminal', paneId: 'p', shown: 'claude', doc: '{}' } as unknown as Tab]
  try {
    await quitAsked()
    flushSync()
    expect(asked).toEqual(['quit_confirmed'])
    expect(document.querySelector('[role="alertdialog"]')).toBe(null)
  } finally {
    sessions.delete('a')
    workspace.tabs = was
  }
})
test('a short press of Cmd+Q says to hold it, and the words go again', async () => {
  vi.useFakeTimers()
  await holdToQuit()
  flushSync()
  expect(document.body.textContent).toContain('Hold ⌘Q to quit')
  await elapse(1_000)
  expect(holding.shown).toBe(true)
  await elapse(1_000)
  expect(holding.shown).toBe(false)
  vi.useRealTimers()
})
