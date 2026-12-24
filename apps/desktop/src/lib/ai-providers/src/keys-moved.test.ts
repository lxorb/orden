import { beforeEach, expect, test, vi } from 'vitest'

const machine = vi.hoisted(() => ({ os: 'macos', keys: new Set<string>(), signedIn: false, locked: false }))
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  isNative: true,
  platform: () => machine.os,
  invoke: (command: string, args: { name?: string }) => {
    if (machine.locked && command !== 'write_log') return Promise.reject(new Error('the keychain is locked'))
    if (command === 'secret_read') return Promise.resolve(machine.keys.has(args.name ?? '') ? 'k' : null)
    if (command === 'chatgpt_account') return Promise.resolve(machine.signedIn ? {} : null)
    return Promise.resolve(null)
  },
}))
vi.mock('./store.svelte', () => ({
  ai: {
    providers: [
      { id: 'anthropic', kind: 'anthropic' },
      { id: 'local', kind: 'claude-code' },
    ],
    names: { anthropic: 'anthropic' },
    login: () => Promise.resolve('chatgpt/refresh'),
  },
}))
beforeEach(() => {
  localStorage.clear()
  machine.os = 'macos'
  machine.keys = new Set()
  vi.resetModules()
})
async function checked(): Promise<boolean> {
  const { keysMoved } = await import('./keys-moved.svelte')
  return keysMoved.check()
}
test('a Mac whose key is not here any more is told, once', async () => {
  expect(await checked()).toBe(true)
  expect(await checked()).toBe(false)
})
test('a Mac with its keys typed again is told nothing', async () => {
  machine.keys = new Set(['anthropic'])
  expect(await checked()).toBe(false)
})
test('another machine kept its keys where they were, and is told nothing', async () => {
  machine.os = 'linux'
  expect(await checked()).toBe(false)
})
test('a keychain that is locked is not one without keys: nothing is told, no account is signed out, and it is asked again', async () => {
  const { plans } = await import('./local/status.svelte')
  machine.locked = true
  expect(await checked()).toBe(false)
  expect((await plans.check({ id: 'chatgpt', kind: 'chatgpt' })).state).toBe('unknown')
  machine.locked = false
  expect((await plans.check({ id: 'chatgpt', kind: 'chatgpt' })).state).toBe('out')
  expect(await checked()).toBe(true)
})
