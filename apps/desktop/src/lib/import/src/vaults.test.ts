import { describe, expect, test, vi } from 'vitest'

const coded = vi.hoisted(() => (said: string) => Uint8Array.from(said, (one) => one.charCodeAt(0)).buffer)
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<object>()),
  invoke: (command: string, args: Record<string, unknown>) => {
    if (command === 'obsidian_vault_files') {
      return Promise.resolve([
        { path: 'Attachments/locked.png' },
        { path: 'Home.md', modified: 1_600_000_000_000, created: 1_500_000_000_000 },
        { path: 'Café.md' },
        { path: 'Wide.md' },
      ])
    }
    if (command === 'read_obsidian_file' && args.path === 'Home.md') {
      return Promise.resolve(coded('# Home'))
    }
    if (command === 'read_obsidian_file' && args.path === 'Café.md') {
      return Promise.resolve(coded('Caf\xe9'))
    }
    if (command === 'read_obsidian_file' && args.path === 'Wide.md') {
      return Promise.resolve(coded('\xff\xfeW\x00\xe9\x00'))
    }
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    return Promise.reject(`/home/me/Brain/${String(args.path)} could not be read: Permission denied`)
  },
  isDesktop: true,
}))
const { vaultSources } = await import('./vaults')
describe('a vault read where it is', () => {
  test('names the file it could not read', async () => {
    const sources = await vaultSources({ name: 'Brain', path: '/home/me/Brain' })
    const [locked, home] = sources
    await expect(home?.text()).resolves.toBe('# Home')
    await expect(locked?.bytes()).rejects.toThrow('Attachments/locked.png could not be read: Permission denied')
  })
  test('knows when each file was written, and nothing it was not told', async () => {
    const [locked, home] = await vaultSources({ name: 'Brain', path: '/home/me/Brain' })
    expect(home?.times).toEqual({ modified: 1_600_000_000_000, created: 1_500_000_000_000 })
    expect(locked?.times).toBeUndefined()
  })
  test('reads a note written in another encoding as the words it holds', async () => {
    const [, , cafe, wide] = await vaultSources({ name: 'Brain', path: '/home/me/Brain' })
    await expect(cafe?.text()).resolves.toBe('Café')
    await expect(wide?.text()).resolves.toBe('Wé')
  })
})
