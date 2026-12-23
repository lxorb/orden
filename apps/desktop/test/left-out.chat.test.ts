import { portProvided } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'

vi.stubGlobal('localStorage', memoryStorage())
await import('../src/lib/sync-base-ports')
await import('../src/lib/no-workspace-ports')
const { chatsOn } = await import('../src/lib/gates/src/api')
const chats = await import('../src/lib/chats-client/src/api')

test('Orden Chat has chats on, no files to place one in and no space to pair', () => {
  expect(chatsOn()).toBe(true)
  for (const port of ['chats.places', 'chats', 'chats.demo', 'hub.device', 'sync.pairing'] as const)
    expect(portProvided(port), port).toBe(false)
})
test('what needs chats in files is refused by name', async () => {
  const { chatPlaces, chatsDemo, chatContext, loadChatLinks, chatVerbs, chatsCarried } = chats
  for (const only of [chatPlaces, chatsDemo, chatContext, loadChatLinks, chatVerbs, () => chatsCarried('/a', '/b')])
    await expect(only()).rejects.toThrow('only the full Orden keeps chats in files')
})
