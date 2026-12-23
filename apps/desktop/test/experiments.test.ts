import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(store))
await import('../src/lib/theme-ports')
const { EXPERIMENTAL_WORD, hiddenKinds, KINDS_KEY, PASS_WORD, passOn, receive, TIME_WORD, timeOn } =
  await import('../src/lib/gates/src/api')
const { runnable } = await import('../src/lib/shortcuts/src/api')
const { settingDeclarations } = await import('../src/lib/settings/src/api')
const { appCommands } = await import('../src/lib/commands/src/api')
const { offeredKinds } = await import('../src/lib/new-here/src/api')
const { openPass } = await import('../src/lib/pass-sync/src/api')

const fields = await (await settingDeclarations()).declarations()
const kept = () => JSON.parse(store.get(KINDS_KEY) ?? '[]') as string[]
const palette = () => appCommands().map((one) => one.id)
beforeEach(() => {
  store.set(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD, 'canvas']))
  hiddenKinds.restore()
})
function field(key: string) {
  const found = fields.find((one) => one.key === key)
  if (found?.kind !== 'switch') throw new Error(`no switch ${key}`)
  return found
}
test.each([
  {
    key: 'experimental.timeTracker',
    word: TIME_WORD,
    on: timeOn,
    shown: () => ['app.time', 'time.tab', 'time.start', 'time.stop'].map(runnable),
  },
  {
    key: 'experimental.passwordManager',
    word: PASS_WORD,
    on: passOn,
    shown: () => [
      ...['pass', 'pass-lock', 'pass-new-login', 'pass-generate'].map((id) => palette().includes(id)),
      runnable('app.pass'),
      offeredKinds().some((one) => one.kind === 'pass'),
      openPass() !== null,
    ],
  },
])('$key is off with nothing of it to reach, until Settings or the account turns it on', ({ key, word, on, shown }) => {
  expect([field(key).initial, field(key).get(), on()]).toEqual([false, false, false])
  expect(shown()).not.toContain(true)
  receive({ hiddenKinds: [EXPERIMENTAL_WORD, word] })
  expect(on()).toBe(true)
  receive({ hiddenKinds: [EXPERIMENTAL_WORD, 'canvas'] })
  expect(on()).toBe(false)
  field(key).set(true)
  expect(shown()).not.toContain(false)
  expect(kept()).toEqual([EXPERIMENTAL_WORD, 'canvas', word])
  hiddenKinds.hidden = []
  hiddenKinds.restore()
  expect(on()).toBe(true)
  expect(hiddenKinds.offers('canvas')).toBe(false)
  field(key).set(false)
  expect([on(), kept()]).toEqual([false, [EXPERIMENTAL_WORD, 'canvas']])
})
