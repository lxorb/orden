import 'fake-indexeddb/auto'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { joined, room, voice as spoken } from '../src/sound.fixture'

const world = vi.hoisted(() => ({
  said: 'live words',
  heard: undefined as ((sound: Float32Array) => void) | undefined,
}))
vi.mock('../src/capture', () => ({
  capture: (heard: (sound: Float32Array) => void) => {
    world.heard = heard
    return Promise.resolve(() => undefined)
  },
}))
vi.mock('../src/recorder/transcribe', () => ({ heardPiece: () => Promise.resolve({ text: world.said, language: '' }) }))
const { engines } = await import('../src/api')
const { default: Draft } = await import('./Draft.svelte')
function opened(draft: { text: string }) {
  const drawn = mount(Draft, { target: document.body, props: { draft } })
  flushSync()
  const field = document.querySelector('textarea')!
  field.setSelectionRange(field.value.length, field.value.length)
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', altKey: true, bubbles: true }))
  return drawn
}
test('a draft left while it listens and opened again has the words once', async () => {
  vi.spyOn(engines, 'now').mockReturnValue('account')
  const draft = { text: 'Note:' }
  const first = opened(draft)
  await vi.waitFor(() => expect(world.heard).toBeDefined())
  world.heard?.(joined(room(0.5), spoken(2)))
  await vi.waitFor(() => expect(draft.text).toBe('Note: live words'))
  await unmount(first)
  await settle()
  expect(draft.text).toBe('Note:')
  world.said = 'Final words.'
  const again = opened(draft)
  await vi.waitFor(() => expect(draft.text).toBe('Note: Final words.'))
  await unmount(again)
})
