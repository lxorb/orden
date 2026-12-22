import { expect, test, vi } from 'vitest'

vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isMobile: true,
}))
vi.mock('../../platform/src/mobile-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/mobile-bridge')>()),
  frameWord: () => Promise.resolve(''),
}))
const store = {
  secretRead: vi.fn(() => 'sk-kept'),
  secretWrite: vi.fn(),
  secretForget: vi.fn(),
}
vi.stubGlobal('__ORDEN_SYSTEM__', store)
const { NoWord } = await import('../../platform/src/mobile-bridge')
const { memoryStorage } = await import('../../../../test/disk')
const account = { id: 'openai', kind: 'openai', name: '', model: '' }
vi.stubGlobal('localStorage', memoryStorage())
localStorage.setItem('orden:ai-accounts', JSON.stringify({ version: 1, accounts: [account] }))
const { ai, ...keys } = await import('./api')
test('a key written with no word is not taken for saved, and one not forgotten is tried again', async () => {
  const had = ai.names.openai
  await expect(keys.writeKey('openai', 'sk-new')).rejects.toBeInstanceOf(NoWord)
  expect(ai.names.openai).toBe(had)
  await keys.writeKey(ai.add('gemini').id, '')
  expect((await ai.fresh()).loose).toHaveLength(1)
  expect(store.secretWrite).not.toHaveBeenCalled()
  expect(store.secretForget).not.toHaveBeenCalled()
})
test('a key read with no word is not taken for missing', async () => {
  await expect(keys.readSecret('openai')).rejects.toBeInstanceOf(NoWord)
  await expect(keys.hasKey('openai')).rejects.toBeInstanceOf(NoWord)
  expect(store.secretRead).not.toHaveBeenCalled()
})
