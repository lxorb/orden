import { beforeEach, expect, test, vi } from 'vitest'
import { comesBack, goesAway } from '../../../../../test/away'
import { elapse } from '../../../../../test/effects/settle'

const opened: (() => void)[] = []
vi.mock('../../../sync-client/src/api', async (original) => ({
  ...(await original<typeof import('../../../sync-client/src/api')>()),
  hub: {
    on: () => () => undefined,
    opened: (run: () => void) => {
      opened.push(run)
      return () => undefined
    },
  },
}))
vi.mock('../../../platform/src/api', async (original) =>
  (await import('../../../../../test/away')).awayFrom(await original<typeof import('../../../platform/src/api')>()),
)
const ring = vi.hoisted((): Record<string, string> => ({}))
vi.mock('../../../platform/src/secrets', async (original) => ({
  ...(await original<typeof import('../../../platform/src/secrets')>()),
  readSecret: (id: string) => Promise.resolve(ring[id] ?? null),
  writeSecret: (id: string, key: string) => Promise.resolve(void Object.assign(ring, { [id]: key })),
  forgetSecret: (id: string) => Promise.resolve(void Reflect.deleteProperty(ring, id)),
}))
vi.useFakeTimers()
const { memoryStorage } = await import('../../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
await import('../../../sync-client/src/api')
const { ai } = await import('../store.svelte')
const { startVault, vault, world } = await import('./start.svelte')
const { movedSince, movesAfter } = await import('../moves')
const { forgetKey, writeKey } = await import('../api')
const { tableOf } = await import('./shelf')
const removals = async () => tableOf(await ai.fresh(), 'u1').removed
const marks = () => ({})
beforeEach(async () => {
  for (const name of Object.keys(ring)) Reflect.deleteProperty(ring, name)
  await ai.fresh()
  await ai.change((shelf) => ({ ...shelf, owner: 'u1', tables: {}, loose: [] }))
})
test('a hub open again reads the vault again, and so does the return of the app the phone had in the background, not before', async () => {
  const refresh = vi.spyOn(vault, 'refresh').mockResolvedValue()
  startVault()
  await vi.waitFor(() => expect(opened).not.toHaveLength(0))
  refresh.mockClear()
  for (const run of opened) run()
  expect(refresh).toHaveBeenCalledOnce()
  goesAway()
  await elapse(60 * 60_000)
  expect(refresh).toHaveBeenCalledOnce()
  comesBack()
  expect(refresh).toHaveBeenCalledTimes(2)
  goesAway()
  vault.owed = true
  await elapse(30 * 60_000)
  expect(refresh.mock.calls.length).toBeGreaterThan(2)
  vault.owed = false
  comesBack()
})
test('what a person removes is noted for the account served, and a quiet forget is not', async () => {
  const made = ai.add('gemini')
  expect(made.id).toMatch(/^gemini-.{13}$/)
  const print = expect.stringMatching(/^[0-9a-f]{32}$/) as string
  await writeKey(made.id, 'sk-1')
  await forgetKey(made.id, true)
  expect(await removals()).toEqual({ accounts: {}, keys: {} })
  await writeKey(made.id, 'sk-1')
  await forgetKey(made.id)
  expect(await removals()).toEqual({ accounts: {}, keys: { [made.id]: [print] } })
  await writeKey(made.id, 'sk-2')
  expect((await removals()).keys).toEqual({})
  ai.remove(made.id)
  await ai.written()
  expect((await removals()).accounts).toEqual({ [made.id]: [print] })
})
test('what a person types, adds or removes while a round is on its way stays as they left it', async () => {
  const [typed, away, forgotten] = [ai.add('gemini'), ai.add('gemini'), ai.add('gemini')]
  await writeKey(typed.id, 'sk-old')
  await writeKey(away.id, 'sk-away')
  await writeKey(forgotten.id, 'sk-old')
  const before = await world.local('u1')
  const other = { ...typed, id: 'gemini-other' }
  const accounts = { ...before.accounts, accounts: [...before.accounts.accounts, other] }
  await writeKey(typed.id, 'sk-typed')
  await writeKey(forgotten.id, 'sk-typed-too')
  ai.remove(away.id)
  const late = ai.add('openai')
  const theirs = { accounts, keys: { [typed.id]: 'sk-theirs', 'gemini-other': 'sk-other' }, seen: {} }
  await world.take('u1', theirs, before, {}, marks)
  const now = await world.local('u1')
  expect(now.keys).toEqual({ [typed.id]: 'sk-typed', [forgotten.id]: 'sk-typed-too', 'gemini-other': 'sk-other' })
  expect(Object.values(ring).sort()).toEqual(Object.values(now.keys).sort())
  expect(ai.accounts.map((one) => one.id).sort()).toEqual([typed.id, forgotten.id, 'gemini-other', late.id].sort())
})
test('a round that lost its turn leaves what is there now: another write on its way, and another account signed in', async () => {
  const before = await world.local('u1')
  const accounts = { accounts: [ai.add('gemini')], active: {}, defaultVendor: '' as const, uses: {} }
  const base = { accounts, keys: {}, seen: {} }
  await world.take('u1', base, before, {}, () => ({ sent: { write: 'now', base } }))
  await world.sent('u1', 'before', { accounts: {}, keys: {} })
  expect(tableOf(await ai.fresh(), 'u1')).toMatchObject({ base: null, sent: { write: 'now' } })
  await ai.change((shelf) => ({ ...shelf, owner: 'u2', tables: {} }))
  await world.take('u1', { ...base, keys: { [accounts.accounts[0]?.id ?? '']: 'sk-late' } }, before, {}, marks)
  expect((await ai.fresh()).tables).not.toHaveProperty('u1')
  expect(ring).toEqual({})
})
test('a move is kept before the accounts are taken, with the account that stayed on its id, and once when a window that read the keys later says it too', async () => {
  const before = await world.local('u1')
  const account = { id: 'openai', kind: 'openai' as const, name: 'OpenAI', model: '' }
  const accounts = { accounts: [account], active: {}, defaultVendor: '' as const, uses: {} }
  const to = { accounts, keys: { openai: 'sk-theirs' }, seen: {} }
  const seen: string[] = []
  const change = ai.change.bind(ai)
  vi.spyOn(ai, 'change').mockImplementation((make) => {
    seen.push(movedSince('openai', 0))
    return change(make)
  })
  await world.take('u1', to, { ...before, accounts, keys: { openai: 'sk-mine' } }, { openai: 'openai-9' }, marks)
  await world.take('u1', to, { ...before, accounts, keys: { openai: 'sk-theirs' } }, { openai: 'openai-9' }, marks)
  expect(seen[0]).toBe('openai-9')
  expect(movesAfter(0).filter((one) => one.to === 'openai-9')).toEqual([
    expect.objectContaining({
      from: 'openai',
      to: 'openai-9',
      who: expect.stringMatching(/^openai\|\|.+/) as string,
    }),
  ])
})
