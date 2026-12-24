import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { SpaceNews } from './space-watch'

interface Heard {
  onmessage: (message: unknown) => void
}
interface Bridge {
  sent: unknown[]
  commands: { command: string; args: unknown }[]
  answer: unknown
}
const bridge = vi.hoisted((): Bridge => ({ sent: [], commands: [], answer: null }))
vi.mock('./native', () => ({
  Channel: class {
    onmessage: (message: unknown) => void = () => undefined
  },
  invoke: (command: string, args?: { listing?: Heard; news?: Heard }) => {
    bridge.commands.push({ command, args })
    const channel = args?.listing ?? args?.news
    for (const one of bridge.sent) channel?.onmessage(one)
    return Promise.resolve(bridge.answer)
  },
}))
const { fileIdentity, scanSpace, watchSpaces } = await import('./space-watch')
beforeEach(() => {
  bridge.sent = []
  bridge.commands = []
  bridge.answer = null
})
const listed = { path: '/s/Plan.md', dir: false, size: 5, mtime: 1_700_000_000_000, id: '2a:1f' }
test('what the watcher says is handed on', async () => {
  const good: SpaceNews = { root: '/s', changes: [], scan: true, gone: false }
  bridge.sent = [good]
  const heard: SpaceNews[] = []
  await watchSpaces(['/s'], (news) => heard.push(news))
  expect(heard).toEqual([good])
  expect(bridge.commands.map((one) => one.command)).toEqual(['space_watch'])
})
describe('a listing', () => {
  test('is every chunk, in order, once the last one says done', async () => {
    const second = { ...listed, path: '/s/Idea.md' }
    bridge.sent = [
      { listed: [listed], done: false },
      { listed: [second], done: true },
    ]
    expect(await scanSpace('/s')).toEqual([listed, second])
    expect(bridge.commands.map((one) => one.command)).toEqual(['space_scan'])
  })
})
test('an identity is text, or nothing where nothing is', async () => {
  bridge.answer = '2a:1f'
  expect(await fileIdentity('/s/Plan.md')).toBe('2a:1f')
  bridge.answer = null
  expect(await fileIdentity('/s/Gone.md')).toBeNull()
  expect(bridge.commands.at(-1)).toEqual({ command: 'file_identity', args: { path: '/s/Gone.md' } })
})
