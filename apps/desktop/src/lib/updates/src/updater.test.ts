import { beforeEach, describe, expect, test, vi } from 'vitest'
import { GIVE_UP } from '../../parting/src/api'

const world = vi.hoisted(() => ({
  manager: null as string | null,
  version: '1.4.0',
  downloads: 0,
  closes: 0,
  asked: [] as string[],
  holding: false,
  answer: (): void => undefined,
  installs: 0,
  mayInstall: true,
  askFails: false,
  installFails: false,
  askedToInstall: [] as unknown[],
  systemUpdates: [] as unknown[],
  notUpdated: null as { refused: boolean; command: string | null; reason: string } | null,
  relaunched: 0,
  relaunchFails: false,
}))
vi.mock('@tauri-apps/plugin-process', () => ({
  relaunch: () => {
    world.relaunched++
    return world.relaunchFails ? Promise.reject(new Error('stuck')) : Promise.resolve()
  },
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: unknown) => {
    world.asked.push(command)
    if (command === 'update_may_install') {
      world.askedToInstall.push(args)
      return world.askFails ? Promise.reject(new Error('gone')) : Promise.resolve(world.mayInstall)
    }
    if (command === 'install_manager') return Promise.resolve(world.manager)
    if (command === 'update_install_failed' && world.holding)
      return new Promise((done) => (world.answer = () => done(null)))
    if (command === 'system_update') {
      world.systemUpdates.push(args)
      const not = world.notUpdated
      return not ? Promise.reject(Object.assign(new Error(not.reason), not)) : Promise.resolve(null)
    }
    if (command === 'check_update') {
      return Promise.resolve({
        rid: 7,
        currentVersion: '1.3.0',
        version: world.version,
        rawJson: {},
      })
    }
    return Promise.resolve(null)
  },
}))
vi.mock('@tauri-apps/plugin-updater', () => ({
  Update: class {
    version: string
    constructor(found: { version: string }) {
      this.version = found.version
    }
    download() {
      world.downloads++
      return Promise.resolve()
    }
    close() {
      world.closes++
      return Promise.resolve()
    }
    install() {
      world.installs++
      return world.installFails ? Promise.reject(new Error('refused')) : Promise.resolve()
    }
  },
}))
let updater: typeof import('./updater')
beforeEach(async () => {
  world.manager = null
  world.version = '1.4.0'
  world.downloads = 0
  world.closes = 0
  world.asked = []
  world.holding = false
  world.installs = 0
  world.mayInstall = true
  world.askFails = false
  world.installFails = false
  world.askedToInstall = []
  world.systemUpdates = []
  world.notUpdated = null
  world.relaunched = 0
  world.relaunchFails = false
  vi.resetModules()
  updater = await import('./updater')
})
describe('where a package manager keeps the install', () => {
  test('finds the version and fetches nothing', async () => {
    world.manager = 'scoop'
    expect(await updater.stageUpdate('stable')).toBe('1.4.0')
    expect(world.downloads).toBe(0)
    expect(world.closes).toBe(1)
    expect(updater.ready()).toBe(false)
    expect(updater.stagedVersion()).toBe(null)
    expect(updater.announcedVersion()).toBe('1.4.0')
  })
  test('answers nothing for the version it found already, and the next one again', async () => {
    world.manager = 'brew'
    await updater.stageUpdate('stable')
    expect(await updater.stageUpdate('stable')).toBe(null)
    world.version = '1.5.0'
    expect(await updater.stageUpdate('stable')).toBe('1.5.0')
  })
  test('asks which manager once', async () => {
    world.manager = 'apt'
    await updater.stageUpdate('stable')
    await updater.stageUpdate('stable')
    expect(world.asked.filter((command) => command === 'install_manager')).toHaveLength(1)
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
    expect(world.systemUpdates).toEqual([{ channel: 'unstable', version: '1.4.0' }])
    expect(world.relaunched).toBe(1)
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
    expect(world.relaunched).toBe(0)
  })
  test('says nothing when the password was turned down', async () => {
    world.notUpdated = { refused: true, command: null, reason: 'the password was not given' }
    expect(await (await import('./system-update')).updateBySystem('1.4.0', 'stable')).toBe(null)
    expect(world.relaunched).toBe(0)
  })
})
describe('where the app updates itself', () => {
  test('downloads the update, as it always has', async () => {
    expect(await updater.stageUpdate('stable')).toBe('1.4.0')
    expect(world.downloads).toBe(1)
    expect(updater.stagedVersion()).toBe('1.4.0')
    expect(updater.announcedVersion()).toBe(null)
  })
})
describe('the installer on the way out', () => {
  test('a window told no leaves the update alone', async () => {
    await updater.stageUpdate('stable')
    world.mayInstall = false
    expect(await updater.installStaged(true)).toBe(false)
    expect(world.installs).toBe(0)
    expect(world.askedToInstall).toEqual([{ closing: true }])
  })
  test('an ask the app could not answer installs nothing, and the update stays for the next time', async () => {
    await updater.stageUpdate('stable')
    world.askFails = true
    expect(await updater.installStaged(true)).toBe(false)
    await updater.restartToUpdate()
    expect(world.installs).toBe(0)
    expect(world.relaunched).toBe(0)
    world.askFails = false
    expect(await updater.installStaged(true)).toBe(true)
    expect(world.installs).toBe(1)
  })
  test('a window told no tells the others to look', async () => {
    await updater.stageUpdate('stable')
    world.mayInstall = false
    let stop: () => void = () => undefined
    const heard = new Promise<void>((resolve) => {
      stop = updater.hearHandedOn(resolve)
    })
    await updater.installStaged(true)
    await heard
    stop()
  })
  test('an installer that did not start has given its turn back when it says so, so another window may try', async () => {
    await updater.stageUpdate('stable')
    world.installFails = true
    world.holding = true
    let said = false
    const installing = updater.installStaged().then((one) => {
      said = true
      return one
    })
    await vi.waitFor(() => expect(world.asked).toContain('update_install_failed'))
    expect(said).toBe(false)
    world.answer()
    expect(await installing).toBe(false)
  })
  test('a window told yes runs it, once', async () => {
    await updater.stageUpdate('stable')
    expect(await updater.installStaged(true)).toBe(true)
    expect(await updater.installStaged(true)).toBe(false)
    expect(world.installs).toBe(1)
  })
  test('a restart asks as the whole app, not as a window closing', async () => {
    await updater.stageUpdate('stable')
    expect(await updater.installStaged()).toBe(true)
    expect(world.askedToInstall).toEqual([{ closing: false }])
  })
})
describe('Restart now', () => {
  test('after an install that failed tries the downloaded update again', async () => {
    await updater.stageUpdate('stable')
    world.installFails = true
    await updater.restartToUpdate()
    expect([world.installs, world.relaunched, updater.ready()]).toEqual([1, 0, true])
    world.installFails = false
    await updater.restartToUpdate()
    expect([world.installs, world.relaunched, world.downloads]).toEqual([2, 1, 1])
    expect(updater.ready()).toBe(false)
  })
  test('after a relaunch that failed relaunches into the installed update', async () => {
    await updater.stageUpdate('stable')
    world.relaunchFails = true
    await updater.restartToUpdate()
    world.relaunchFails = false
    await updater.restartToUpdate()
    expect([world.installs, world.relaunched]).toEqual([1, 2])
  })
  test('an installed update is not fetched again', async () => {
    await updater.stageUpdate('stable')
    await updater.installStaged()
    expect(await updater.stageUpdate('stable')).toBe(null)
    expect(world.downloads).toBe(1)
  })
  test('a window closing after an install that failed leaves the update to try again', async () => {
    await updater.stageUpdate('stable')
    world.installFails = true
    expect(await updater.installStaged(true)).toBe(false)
    expect(updater.stagedVersion()).toBe('1.4.0')
  })
})
describe('settling for another window s installer', () => {
  test('says so once what is owed has landed', async () => {
    let landed: () => void = () => undefined
    const owed = new Promise<void>((resolve) => (landed = resolve))
    const settling = updater.settledForInstaller(() => owed)
    await Promise.resolve()
    expect(world.asked).not.toContain('update_settled')
    landed()
    await settling
    expect(world.asked).toContain('update_settled')
  })
  test('says so anyway once it has waited as long as a window going does', async () => {
    vi.useFakeTimers()
    try {
      const settling = updater.settledForInstaller(() => new Promise(() => undefined))
      await vi.advanceTimersByTimeAsync(GIVE_UP - 1)
      expect(world.asked).not.toContain('update_settled')
      await vi.advanceTimersByTimeAsync(1)
      await settling
      expect(world.asked).toContain('update_settled')
    } finally {
      vi.useRealTimers()
    }
  })
})
