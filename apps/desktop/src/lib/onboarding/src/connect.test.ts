import { beforeEach, expect, test, vi } from 'vitest'

interface Held {
  id: string
  kind: string
  name?: string
  model?: string
}
const GOOD = 'sk-good'
const FAILED = { state: 'failed' }
const accounts: Held[] = []
const secrets = new Map<string, string>()
const told: string[] = []
const machine = { readable: true, standing: { state: 'missing' } as { state: string; program?: string }, starts: true }
let made = 0
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  openExternal: () => Promise.resolve(),
}))
vi.mock('../../ai-providers/src/api', () => ({
  ai: {
    get accounts() {
      return accounts
    },
    add: (kind: string) => {
      const one = { id: `${kind}-${++made}`, kind }
      accounts.push(one)
      return one
    },
    update: (id: string, change: Partial<Held>) => {
      const one = accounts.find((held) => held.id === id)
      if (one) Object.assign(one, change)
    },
    remove: (id: string) => {
      const at = accounts.findIndex((held) => held.id === id)
      if (at !== -1) accounts.splice(at, 1)
    },
    written: () => Promise.resolve(),
  },
  readSecret: (id: string) =>
    machine.readable ? Promise.resolve(secrets.get(id) ?? null) : Promise.reject(new Error('locked')),
  writeKey: (id: string, key: string, quiet = false) => {
    if (!quiet) told.push(key)
    return Promise.resolve(void secrets.set(id, key))
  },
  forgetKey: (id: string, quiet = false) => {
    if (!quiet) told.push('forgotten')
    return Promise.resolve(void secrets.delete(id))
  },
  listModels: (account: Held) =>
    secrets.get(account.id) === GOOD ? Promise.resolve([{ id: 'm' }]) : Promise.reject(new Error('401 bad key')),
  firstModel: () => 'm',
  chatgptPlan: () => Promise.resolve({}),
  localCli: () =>
    Promise.resolve({
      plans: { check: () => Promise.resolve(machine.standing), watch: () => undefined },
      signIn: () => Promise.resolve(machine.starts),
    }),
}))
const { connectCompatible, connectKey, signInWith } = await import('./connect')
beforeEach(() => {
  accounts.length = 0
  secrets.clear()
  told.length = 0
  Object.assign(machine, { readable: true, standing: { state: 'missing' }, starts: true })
})
const openRouter = { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyed: true }
test('a wrong key for a provider with no account yet leaves neither an account nor a key, and the right one leaves one', async () => {
  expect(await connectKey('openai', 'sk-wrong')).toMatchObject(FAILED)
  expect(await connectCompatible(openRouter as never, 'sk-wrong')).toMatchObject(FAILED)
  expect(accounts).toEqual([])
  expect(secrets.size).toBe(0)
  expect(await connectCompatible(openRouter as never, GOOD)).toMatchObject({ state: 'in' })
  expect(accounts.map((one) => [one.kind, one.name, one.model])).toEqual([['compatible', 'OpenRouter', 'm']])
  expect([...secrets.values()]).toEqual([GOOD])
})
test('a wrong key typed over an account that already works keeps the key it had, readable or not', async () => {
  accounts.push({ id: 'anthropic-held', kind: 'anthropic', model: 'm' })
  secrets.set('anthropic-held', GOOD)
  for (const readable of [true, false]) {
    machine.readable = readable
    expect(await connectKey('anthropic', 'sk-wrong')).toMatchObject(FAILED)
    expect(secrets.get('anthropic-held')).toBe(GOOD)
  }
  expect(accounts).toHaveLength(1)
})
test('a wrong key typed where none is held is told to nobody', async () => {
  accounts.push({ id: 'anthropic-held', kind: 'anthropic', model: 'm' })
  expect(await connectKey('anthropic', 'sk-wrong')).toMatchObject(FAILED)
  expect(secrets.size).toBe(0)
  expect(told).toEqual([])
  expect(await connectKey('anthropic', GOOD)).toMatchObject({ state: 'in' })
  expect(told).toEqual([GOOD])
})
test('a sign-in to a program not installed, or that never starts, leaves no account it made and keeps one it found', async () => {
  const never = { standing: { state: 'out', program: '/usr/bin/gemini' }, starts: false }
  for (const standing of [{ standing: { state: 'missing' } }, never]) {
    Object.assign(machine, standing)
    accounts.length = 0
    expect(await signInWith('gemini')).toMatchObject(FAILED)
    expect(accounts).toEqual([])
    accounts.push({ id: 'mine', kind: 'gemini-cli', model: 'gemini' })
    expect(await signInWith('gemini')).toMatchObject(FAILED)
    expect(accounts.map((one) => one.id)).toEqual(['mine'])
  }
  machine.starts = true
  expect(await signInWith('gemini')).toEqual({ state: 'waiting', id: 'mine' })
})
