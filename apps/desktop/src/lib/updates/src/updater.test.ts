import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  asked: [] as [string, unknown][],
  fails: '',
  installed: true,
  notUpdated: null as { refused: boolean; command: string | null; reason: string } | null,
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: unknown) => {
    world.asked.push([command, args])
    if (command === world.fails) return Promise.reject(new Error('gone'))
    if (command === 'install_manager') return Promise.resolve('apt')
    if (command === 'update_look') return Promise.resolve('1.4.0')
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
  Object.assign(world, { asked: [], fails: '', installed: true, notUpdated: null })
  vi.resetModules()
  updater = await import('./updater')
})
describe('where a package manager keeps the install', () => {
  test('asks which manager once', async () => {
    expect([await updater.managedBy(), await updater.managedBy()]).toEqual(['apt', 'apt'])
    expect(names()).toEqual(['install_manager'])
  })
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
  test('the version is what Rust answers, and nothing when it could not look', async () => {
    expect(await updater.look('unstable')).toBe('1.4.0')
    expect(world.asked).toEqual([['update_look', { channel: 'unstable' }]])
    world.fails = 'update_look'
    expect(await updater.look('unstable')).toBe(null)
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
