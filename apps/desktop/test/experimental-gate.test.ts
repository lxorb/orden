import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from './storage'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
vi.mock('../src/lib/platform/src/tauri', async (actual) => ({
  ...(await actual<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
}))
const confirm = vi.hoisted(() => vi.fn((_options: { title: string; detail?: string }) => Promise.resolve(true)))
vi.mock('../src/lib/ui-kit/src/prompt.svelte', () => ({ prompt: { confirm } }))
const gates = await import('../src/lib/gates/src/api')
const { EXPERIMENTAL_WORD, EXPLORER_WORD, PASS_WORD, TIME_WORD, experimentalOn, hiddenKinds, kindsHere, receive } =
  gates
const { experimentalPane } = await import('../src/lib/settings/src/experimental-pane')
const { kindsPane } = await import('../src/lib/settings/src/kinds-pane')
const { account } = await import('../src/lib/accounts/src/account.svelte')
Object.defineProperty(account, 'me', { get: () => 'token' })
const FEATURES = {
  explorer: gates.explorerOn,
  opencode: gates.opencodeOn,
  passwordManager: gates.passOn,
  timeTracker: gates.timeOn,
  databases: gates.basesOn,
}
type Feature = keyof typeof FEATURES
const EVERY = Object.keys(FEATURES) as Feature[]
const fields = () => experimentalPane().groups.flatMap((group) => group.fields)
const feature = (name: Feature) => {
  const found = fields().find((one) => one.key === `experimental.${name}`)
  if (found?.kind !== 'switch') throw new Error(`no switch ${name}`)
  return found
}
const on = () => {
  const said = EVERY.filter((name) => FEATURES[name]())
  expect(EVERY.filter((name) => feature(name).get())).toEqual(said)
  return said
}
const accept = async (name: Feature) => {
  feature(name).set(true)
  await vi.waitFor(() => expect(FEATURES[name]()).toBe(true))
}
beforeEach(() => {
  store.clear()
  hiddenKinds.restore()
  confirm.mockClear()
})
describe('an experimental feature', () => {
  test('is off at first, with no switch over them all, and in Note types no more', () => {
    expect([on(), fields().length]).toEqual([[], EVERY.length])
    const kinds = kindsPane().groups.flatMap((group) => group.fields.map((one) => one.key))
    expect(kinds.filter((key) => key === 'kinds.explorer' || key === 'kinds.pass')).toEqual([])
  })
  test('is turned on after one warning for them all, which Cancel leaves as it was', async () => {
    confirm.mockResolvedValueOnce(false)
    feature('databases').set(true)
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(confirm.mock.lastCall?.[0]).toMatchObject({ title: 'Turn on experimental features?' })
    expect([experimentalOn(), hiddenKinds.hidden]).toEqual([false, []])
    await accept('databases')
    for (const name of EVERY) feature(name).set(true)
    expect(on()).toEqual(EVERY)
    expect(kindsHere()).toEqual(expect.arrayContaining(['explorer', 'pass']))
    for (const name of EVERY) feature(name).set(false)
    expect([on(), hiddenKinds.hidden]).toEqual([[], [EXPERIMENTAL_WORD]])
    feature('passwordManager').set(true)
    expect(on()).toEqual(['passwordManager'])
    expect(confirm).toHaveBeenCalledTimes(2)
  })
  test('on from before the warning stays off until it is turned on again', async () => {
    store.set(gates.KINDS_KEY, JSON.stringify([EXPLORER_WORD, PASS_WORD, 'canvas']))
    hiddenKinds.restore()
    expect(on()).toEqual([])
    await accept('timeTracker')
    expect(on()).toEqual(['timeTracker'])
    expect(hiddenKinds.hidden).toEqual(expect.arrayContaining(['canvas', EXPERIMENTAL_WORD, TIME_WORD]))
  })
  test('an account that had all of them on under their old words comes back with everything off', () => {
    const before = ['shown-chats', 'shown-pass', 'shown-explorer', 'shown-time', 'shown-bases']
    store.set(gates.KINDS_KEY, JSON.stringify(before))
    hiddenKinds.restore()
    receive({ hiddenKinds: [...before, EXPERIMENTAL_WORD] })
    expect([experimentalOn(), on()]).toEqual([true, []])
  })
  test('follows the account, with the warning', () => {
    receive({ hiddenKinds: [EXPERIMENTAL_WORD, EXPLORER_WORD] })
    expect(on()).toEqual(['explorer'])
    receive({ hiddenKinds: [EXPLORER_WORD] })
    expect(on()).toEqual([])
  })
})
