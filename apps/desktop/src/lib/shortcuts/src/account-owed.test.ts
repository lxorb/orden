import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  saved: [] as unknown[],
  answer: {},
  failing: false,
  refusing: false,
  user: null as { id: string } | null,
  token: null as string | null,
  leaving: [] as (() => void)[],
  unowned: [] as (() => void)[],
}))
vi.mock('../../accounts/src/account.svelte', () => ({
  account: {
    get user() {
      return world.user
    },
    get known() {
      return world.user
    },
    get noAccountForSure() {
      return world.token === null
    },
    get me() {
      return world.user ? 'token' : null
    },
    forgetWithSession: (clear: () => void) => void world.leaving.push(clear),
    holdsNoAccount: (clear: () => void) => void world.unowned.push(clear),
  },
}))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  return {
    api: {
      saveSettings: (_token: string, patch: unknown) => {
        world.saved.push(patch)
        if (world.refusing) return Promise.reject(new original.ApiError(413, 'too big', { error: 'too big' }))
        return world.failing ? Promise.reject(new Error('offline')) : Promise.resolve({ settings: world.answer })
      },
    },
  }
})
function signedOut() {
  for (const clear of world.leaving) clear()
  world.user = null
  world.token = null
}
async function relaunched() {
  vi.resetModules()
  world.leaving = []
  world.unowned = []
  const { shortcuts } = await import('./shortcuts.svelte')
  shortcuts.restore()
  return { shortcuts }
}
async function settled() {
  const { freed } = await import('../../platform/src/api')
  await freed(`orden:shortcuts-owed:${world.user?.id ?? ''}`)
  await vi.dynamicImportSettled()
  await new Promise((done) => setTimeout(done, 0))
}
beforeEach(() => {
  localStorage.clear()
  world.saved = []
  world.answer = {}
  world.failing = false
  world.refusing = false
  world.user = { id: 'u1' }
  world.token = 'token'
})
test('a shortcut chosen on another device meanwhile is taken from the answer, and the next change here keeps it', async () => {
  const { shortcuts } = await relaunched()
  world.answer = { shortcuts: { 'format.bold': 'Mod-Alt-j', 'format.italic': 'Mod-Alt-k' }, preset: 'custom' }
  shortcuts.set('format.bold', 'Mod-Alt-j')
  await settled()
  expect(shortcuts.keyFor('format.italic')).toBe('Mod-Alt-k')
  shortcuts.set('format.bold', 'Mod-Alt-b')
  await settled()
  expect(world.saved.at(-1)).toMatchObject({
    shortcuts: { 'format.bold': 'Mod-Alt-b', 'format.italic': 'Mod-Alt-k' },
  })
})
test('a set is sent with its keys, for the versions that read those', async () => {
  const { shortcuts } = await relaunched()
  shortcuts.choose('vscode')
  await settled()
  expect(world.saved.at(-1)).toMatchObject({ preset: 'vscode', shortcuts: { 'app.palette': 'Mod-p' } })
  shortcuts.set('format.bold', 'Mod-Alt-j')
  await settled()
  const own = { 'format.bold': 'Mod-Alt-j' }
  expect(world.saved.at(-1)).toMatchObject({
    preset: 'custom-vscode',
    shortcuts: { 'app.palette': 'Mod-p', ...own },
    ownShortcuts: own,
  })
})
test('the last key put back here leaves the key that another device changed meanwhile', async () => {
  const { settingMerged } = await import('../../accounts/src/settings')
  const { shortcuts } = await relaunched()
  const [bold, italic] = [{ 'format.bold': 'Mod-Alt-j' }, { 'format.italic': 'Mod-Alt-k' }]
  shortcuts.receive({ preset: 'custom-default', shortcuts: bold, ownShortcuts: bold })
  world.failing = true
  shortcuts.reset('format.bold')
  await settled()
  world.failing = false
  const both = { ...bold, ...italic }
  const theirs = { preset: 'custom-default', shortcuts: both, ownShortcuts: both }
  const mine = { preset: 'custom-default', shortcuts: {}, ownShortcuts: {}, ...(world.saved.at(-1) as object) }
  const was = { preset: 'custom-default', shortcuts: bold, ownShortcuts: bold }
  const names = ['preset', 'shortcuts', 'ownShortcuts'] as const
  world.answer = Object.fromEntries(names.map((one) => [one, settingMerged(one, was[one], mine[one], theirs[one])]))
  shortcuts.receive(theirs)
  await settled()
  expect(shortcuts.keyFor('format.bold')).not.toBe('Mod-Alt-j')
  expect(shortcuts.keyFor('format.italic')).toBe('Mod-Alt-k')
})
describe('a shortcut changed while the account could not hear it', () => {
  test('outlives a relaunch, wins over the account and is sent again', async () => {
    const first = await relaunched()
    world.failing = true
    first.shortcuts.set('format.bold', 'Mod-Alt-j')
    await settled()
    world.failing = false
    world.saved = []
    const { shortcuts } = await relaunched()
    shortcuts.receive({ shortcuts: {} })
    await settled()
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-j')
    expect(world.saved.at(-1)).toMatchObject({ shortcuts: { 'format.bold': 'Mod-Alt-j' } })
    shortcuts.receive({ shortcuts: { 'format.italic': 'Mod-Alt-k' } })
    expect(shortcuts.keyFor('format.italic')).toBe('Mod-Alt-k')
  })
  test('changed while the answer was on its way is not undone by it', async () => {
    const { shortcuts } = await relaunched()
    shortcuts.set('format.bold', 'Mod-Alt-j')
    shortcuts.receive({ shortcuts: {} })
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-j')
  })
  test('is not pressed on another account', async () => {
    const first = await relaunched()
    world.failing = true
    first.shortcuts.set('format.bold', 'Mod-Alt-j')
    await settled()
    world.failing = false
    world.user = { id: 'u2' }
    const { shortcuts } = await relaunched()
    shortcuts.receive({ shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
  })
})
describe('a shortcut changed before the account is known', () => {
  test('is not undone once it is', async () => {
    world.user = null
    const { shortcuts } = await relaunched()
    shortcuts.set('format.bold', 'Mod-Alt-j')
    world.user = { id: 'u1' }
    shortcuts.receive({ shortcuts: {} })
    await settled()
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-j')
    expect(world.saved.at(-1)).toMatchObject({ shortcuts: { 'format.bold': 'Mod-Alt-j' } })
  })
  test('keeps a change owed to an account across a launch that does not know it yet', async () => {
    const first = await relaunched()
    world.failing = true
    first.shortcuts.set('format.bold', 'Mod-Alt-j')
    await settled()
    world.failing = false
    world.user = null
    const { shortcuts } = await relaunched()
    shortcuts.set('format.italic', 'Mod-Alt-k')
    world.user = { id: 'u1' }
    shortcuts.receive({ shortcuts: {} })
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-j')
    expect(shortcuts.keyFor('format.italic')).toBe('Mod-Alt-k')
  })
})
describe('a shortcut the account turned down', () => {
  test('is owed no longer, so the account is heard again', async () => {
    const { shortcuts } = await relaunched()
    world.refusing = true
    shortcuts.set('format.bold', 'Mod-Alt-j')
    await settled()
    world.refusing = false
    shortcuts.receive({ shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
  })
})
describe('signing out', () => {
  test('keeps what is owed for the account that left, never for the next one', async () => {
    const { shortcuts } = await relaunched()
    world.failing = true
    shortcuts.set('format.bold', 'Mod-Alt-j')
    await settled()
    world.failing = false
    signedOut()
    world.saved = []
    world.token = 'token'
    world.user = { id: 'u2' }
    shortcuts.receive({ shortcuts: { 'format.italic': 'Mod-Alt-q' } })
    await settled()
    expect(world.saved).toEqual([])
    expect(shortcuts.keyFor('format.bold')).not.toBe('Mod-Alt-j')
    expect(shortcuts.keyFor('format.italic')).toBe('Mod-Alt-q')
    signedOut()
    world.token = 'token'
    world.user = { id: 'u1' }
    shortcuts.receive({ shortcuts: {} })
    await settled()
    const own = { 'format.bold': 'Mod-Alt-j' }
    expect(world.saved).toEqual([{ shortcuts: own, preset: 'custom-default', ownShortcuts: own }])
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-j')
    expect(shortcuts.keyFor('format.italic')).not.toBe('Mod-Alt-q')
  })
})
describe('a shortcut changed while the session is read, in a session with no account', () => {
  test('is not sent over the account signed in to later', async () => {
    world.user = null
    const { shortcuts } = await relaunched()
    shortcuts.set('format.italic', 'Mod-Alt-k')
    for (const clear of world.unowned) clear()
    world.user = { id: 'u1' }
    world.saved = []
    shortcuts.receive({ shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    await settled()
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
    expect(world.saved).toEqual([])
  })
})
describe('a shortcut changed while signed out', () => {
  test('stays on this device, and the account’s own are taken at the next sign-in', async () => {
    signedOut()
    const { shortcuts } = await relaunched()
    shortcuts.set('format.italic', 'Mod-Alt-k')
    world.token = 'token'
    world.user = { id: 'u1' }
    world.saved = []
    shortcuts.receive({ shortcuts: { 'format.bold': 'Mod-Alt-b' } })
    await settled()
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-b')
    expect(world.saved).toEqual([])
  })
})
describe('another account signing in on this device', () => {
  test('gets its own shortcuts or the defaults, never the last account’s', async () => {
    const { shortcuts } = await relaunched()
    shortcuts.set('format.bold', 'Mod-Alt-j')
    await settled()
    signedOut()
    world.saved = []
    world.token = 'token'
    world.user = { id: 'u2' }
    shortcuts.receive({})
    await settled()
    expect(shortcuts.keyFor('format.bold')).not.toBe('Mod-Alt-j')
    expect(shortcuts.preset).toBe('default')
    expect(world.saved).toEqual([])
    const again = await relaunched()
    expect(again.shortcuts.keyFor('format.bold')).not.toBe('Mod-Alt-j')
  })
  test('leaves the shortcuts as they were when the same account signs in again', async () => {
    const { shortcuts } = await relaunched()
    shortcuts.set('format.bold', 'Mod-Alt-j')
    await settled()
    signedOut()
    world.token = 'token'
    world.user = { id: 'u1' }
    shortcuts.receive({})
    await settled()
    expect(shortcuts.keyFor('format.bold')).toBe('Mod-Alt-j')
  })
})
