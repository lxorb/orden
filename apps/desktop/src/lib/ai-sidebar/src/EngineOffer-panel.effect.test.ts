import { beforeEach, expect, test, vi } from 'vitest'
import { draw } from '../test/stage.svelte'

const world = vi.hoisted(() => {
  const engine = {
    status: null as { bytes: number; usable: boolean } | null,
    received: null as number | null,
    trouble: null as string | null,
    going: false,
    asked: [] as string[],
    get usable() {
      return engine.status?.usable === true
    },
    look: () => Promise.resolve(void engine.asked.push('look')),
    download: () => Promise.resolve(void engine.asked.push('download')),
    cancel: () => Promise.resolve(void engine.asked.push('cancel')),
  }
  return { engine, on: true }
})
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('../../opencode-client/src/api', async (actual) => ({
  ...(await actual<typeof import('../../opencode-client/src/api')>()),
  engine: world.engine,
  stoppedLine: (kind: string) => (kind === 'offline' ? 'No connection. Try again.' : kind),
}))
vi.mock('../../gates/src/api', async (actual) => ({
  ...(await actual<typeof import('../../gates/src/api')>()),
  opencodeOn: () => world.on,
}))
vi.mock('./Conversation.svelte', () => ({ default: () => undefined }))
vi.mock('./Composer.svelte', () => ({ default: () => undefined }))
const ChatPanel = (await import('./ChatPanel.svelte')).default
beforeEach(() => {
  const status = { bytes: 79341311, usable: false }
  Object.assign(world.engine, { status, received: null, trouble: null, going: false, asked: [] })
  world.on = true
})
test('with the OpenCode engine on and OpenCode not downloaded, the panel offers the download in place of the chat (#2470)', () => {
  const { texts, button } = draw(ChatPanel)
  expect(texts('.offer .words')).toEqual(['OpenCode (79 MB) must be downloaded to use the AI integration.'])
  button('Download')?.click()
  expect(world.engine.asked).toEqual(['download'])
})
test('the download shows how far it is and can be cancelled, and one that stopped says why (#2470)', () => {
  Object.assign(world.engine, { received: 39670656, going: true })
  const { target, button, close } = draw(ChatPanel)
  expect(button('Download')).toBeUndefined()
  expect(target.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50')
  button('Cancel')?.click()
  expect(world.engine.asked).toEqual(['cancel'])
  close()
  Object.assign(world.engine, { trouble: 'offline', going: false })
  const stopped = draw(ChatPanel)
  expect(stopped.button('Download')).toBeDefined()
  expect(stopped.texts('.stopped')).toEqual(['No connection. Try again.'])
})
test('once OpenCode is there, or with the old engine, the panel is the chat; it asks once where it does not know (#2470)', () => {
  world.engine.status = { bytes: 79341311, usable: true }
  expect(draw(ChatPanel).target.querySelector('.offer')).toBeNull()
  world.engine.status = null
  world.on = false
  expect(draw(ChatPanel).target.querySelector('.offer')).toBeNull()
  expect(world.engine.asked).toEqual([])
  world.on = true
  draw(ChatPanel)
  expect(world.engine.asked).toEqual(['look'])
})
