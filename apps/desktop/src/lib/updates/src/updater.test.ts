import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  asked: [] as [string, unknown][],
  fails: '',
  installed: true,
  manager: null as string | null,
  found: null as { version: string; stand: string } | null,
  notUpdated: null as { refused: boolean; command: string | null; reason: string } | null,
}))
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  quietly: () => undefined,
  thisApp: () => Promise.resolve({ manager: world.manager }),
  isNative: true,
  invoke: (command: string, args?: unknown) => {
    world.asked.push([command, args])
    if (command === world.fails) return Promise.reject(new Error('gone'))
    if (command === 'update_look') return Promise.resolve(world.found)
    if (command === 'update_fetch') return Promise.resolve('1.4.1')
    if (command === 'update_install') return Promise.resolve(world.installed)
    if (command === 'system_update') {
      const not = world.notUpdated
      return not ? Promise.reject(Object.assign(new Error(not.reason), not)) : Promise.resolve(null)
    }
    return Promise.resolve(null)
  },
}))
const names = () => world.asked.map(([command]) => command)
let updater: typeof import('./updater')
beforeEach(async () => {
  Object.assign(world, { asked: [], fails: '', installed: true, manager: null, found: null, notUpdated: null })
  vi.resetModules()
  updater = await import('./updater')
})
describe('where the system updates the install', () => {
  test('is apt and dnf, and no other manager', () => {
    expect(['apt', 'dnf', 'aur', 'flatpak', 'snap', 'nix', 'brew', null].map(updater.updatedBySystem)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ])
  })
  test('installs the version on the channel, then restarts', async () => {
    expect(await (await import('./system-update')).updateBySystem('1.4.0', 'unstable')).toBe(null)
    expect(world.asked).toEqual([
      ['system_update', { channel: 'unstable', version: '1.4.0' }],
      ['restart', undefined],
    ])
  })
  test('answers the command for a terminal where it could not, and stays', async () => {
    world.notUpdated = {
      refused: false,
      command: 'sudo dnf upgrade --refresh orden',
      reason: 'no PackageKit',
    }
    expect(await (await import('./system-update')).updateBySystem('1.4.0', 'stable')).toBe(
      'sudo dnf upgrade --refresh orden',
    )
    expect(names()).toEqual(['system_update'])
  })
  test('says nothing when the password was turned down', async () => {
    world.notUpdated = { refused: true, command: null, reason: 'the password was not given' }
    expect(await (await import('./system-update')).updateBySystem('1.4.0', 'stable')).toBe(null)
    expect(names()).toEqual(['system_update'])
  })
})
describe('where the app updates itself', () => {
  test.each([
    ['', null, null, { kind: 'latest' }],
    ['update_look', null, null, { kind: 'unasked' }],
    ['', 'new', null, { kind: 'loading', version: '1.4.0' }],
    ['', 'fetched', null, { kind: 'ready', version: '1.4.0' }],
    ['', 'new', 'apt', { kind: 'system', version: '1.4.0' }],
    ['', 'new', 'brew', { kind: 'news', version: '1.4.0' }],
    ['', 'old', null, { kind: 'old', version: '1.4.0' }],
    ['', 'old', 'dnf', { kind: 'old', version: '1.4.0' }],
    ['', 'old', 'scoop', { kind: 'news', version: '1.4.0' }],
  ])('a look with %s failing that finds one %s for %s', async (fails, stand, manager, card) => {
    Object.assign(world, { fails, manager, found: stand && { version: '1.4.0', stand } })
    expect(await updater.look('unstable')).toEqual(card)
    expect(world.asked).toEqual([['update_look', { channel: 'unstable' }]])
  })
  test('the download says the version it brought, or that it could not', async () => {
    expect(await updater.fetchUpdate('stable', '1.4.0')).toEqual({ kind: 'ready', version: '1.4.1' })
    world.fails = 'update_fetch'
    expect(await updater.fetchUpdate('stable', '1.4.0')).toEqual({ kind: 'unloaded', version: '1.4.0' })
  })
  test.each([
    ['', true, ['update_install', 'restart']],
    ['', false, ['update_install']],
    ['update_install', true, ['update_install']],
    ['restart', true, ['update_install', 'restart']],
  ])('Restart now with %s failing restarts only into an installed update', async (fails, installed, asked) => {
    Object.assign(world, { fails, installed })
    await updater.restartToUpdate('stable')
    expect(names()).toEqual(asked)
    expect(world.asked[0]).toEqual(['update_install', { channel: 'stable', closing: false }])
  })
})
describe('settling for another window s installer', () => {
  test('says so once what is owed has landed', async () => {
    let landed: () => void = () => undefined
    const { writing } = await import('../../parting/src/api')
    writing(new Promise<void>((resolve) => (landed = resolve)))
    const settling = updater.settledForInstaller()
    await Promise.resolve()
    expect(names()).not.toContain('update_settled')
    landed()
    await settling
    expect(names()).toContain('update_settled')
  })
})
