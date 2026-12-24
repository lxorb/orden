import { expect, test, vi } from 'vitest'

const machine = vi.hoisted(() => ({ locked: true, asked: [] as unknown[] }))
vi.mock('../../platform/src/tauri', () => ({
  isNative: true,
  isDesktop: true,
  isMobile: false,
  invoke: (command: string, args?: { names: string[] }) => {
    if (command === 'ai_accounts_read') return Promise.resolve({ text: ACCOUNTS, stamp: '1' })
    if (command !== 'secrets_carry') return Promise.resolve('2')
    machine.asked.push(args?.names)
    return machine.locked ? Promise.reject(new Error('locked')) : Promise.resolve(null)
  },
}))
const ACCOUNTS = JSON.stringify({
  version: 1,
  accounts: [
    { id: 'openai', kind: 'openai', name: '', model: '' },
    { id: 'gemini', kind: 'gemini', name: '', model: '' },
    { id: 'chatgpt', kind: 'chatgpt', name: '', model: '' },
  ],
  names: { openai: 'openai', gemini: `ai-0123abcd-${'0'.repeat(32)}` },
  logins: { chatgpt: 'chatgpt/refresh' },
  owner: '',
})
const { carryKeys } = await import('./api')
test('the keys an older version kept are carried by name until the keyring took them all, and then never again', async () => {
  await expect(carryKeys()).rejects.toThrow('locked')
  machine.locked = false
  await carryKeys()
  await carryKeys()
  expect(machine.asked).toEqual([
    ['openai', 'chatgpt/refresh'],
    ['openai', 'chatgpt/refresh'],
  ])
})
