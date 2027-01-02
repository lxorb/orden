import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const asked = vi.hoisted(() => {
  const answer: unknown = null
  const standing: unknown = null
  return { calls: [] as unknown[], answer, standing }
})
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: (command: string, args: unknown) => {
    if (command === 'ai_cli_status') return Promise.resolve(asked.standing)
    asked.calls.push({ command, args })
    return asked.answer instanceof Error ? Promise.reject(asked.answer) : Promise.resolve(asked.answer)
  },
}))
const { ai, localCli, usage } = await import('./api')
const { plans } = localCli
const CLAUDE = {
  subscription_type: 'max',
  rate_limits: {
    five_hour: null,
    seven_day: { utilization: 92, resets_at: '2026-11-14T05:59:59.826962+00:00' },
  },
}
const CODEX = {
  rateLimits: {
    primary: { usedPercent: 71, windowDurationMins: 300, resetsAt: 1_800_000_000 },
    secondary: { usedPercent: 34, windowDurationMins: 10_080, resetsAt: 1_800_400_000 },
  },
}
describe('reading the usage', () => {
  const work = { id: 'claude-code-2', kind: 'claude-code' } as const
  const codex = { id: 'codex', kind: 'codex' } as const
  async function anew() {
    for (const { id } of ai.accounts) ai.remove(id)
    await ai.written()
    for (const kind of ['claude-code', 'claude-code', 'codex'] as const) ai.add(kind)
    await ai.written()
    asked.standing = { program: '/bin/claude', code: 0, out: '{"loggedIn":true}', err: '', timedOut: false }
    await plans.check(work)
    asked.calls = []
  }
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'], now: Date.parse('2026-11-12T12:00:00Z') })
    asked.answer = null
    await anew()
  })
  afterEach(() => vi.useRealTimers())
  async function told(account: typeof work | typeof codex, answer: unknown) {
    asked.answer = answer
    return await usage.look(account)
  }
  test('finds every window the program tells, with what is used and when it starts anew', async () => {
    const both = { rate_limits: { ...CLAUDE.rate_limits, five_hour: { utilization: 130, resets_at: null } } }
    const week = { minutes: 10_080, used: 92, resets: Date.parse('2026-11-14T05:59:59.826962+00:00') }
    expect(await told(work, both)).toEqual([{ minutes: 300, used: 100, resets: null }, week])
    expect(await told(work, CLAUDE)).toEqual([week])
    const used = (utilization: number) => ({ utilization, resets_at: null })
    const only = (name: string, used: number) => ({ name, minutes: 10_080, used, resets: null })
    const models = {
      model_scoped: [{ display_name: 'Opus', ...used(70) }, { display_name: 'Haiku' }],
      seven_day_opus: used(69),
      seven_day_sonnet: used(20),
    }
    expect(await told(work, { rate_limits: { ...CLAUDE.rate_limits, ...models } })).toEqual([
      week,
      only('Opus', 70),
      only('Sonnet', 20),
    ])
    expect(await told(codex, CODEX)).toEqual([
      { minutes: 300, used: 71, resets: 1_800_000_000_000 },
      { minutes: 10_080, used: 34, resets: 1_800_400_000_000 },
    ])
    const primary = { usedPercent: 100, windowDurationMins: 10_080, resetsAt: null }
    const rateLimitsByLimitId = { codex: { primary }, fast: { limitName: 'Fast', primary }, other: { primary } }
    expect(await told(codex, { rateLimits: { primary: null }, rateLimitsByLimitId })).toEqual([
      only('Fast', 100),
      only('other', 100),
    ])
  })
  test('finds none where the program says there are none, and nothing to show where it says neither', async () => {
    expect(await told(work, { rate_limits_available: false, rate_limits: null })).toEqual([])
    expect(await told(codex, { rateLimits: { primary: null, secondary: null } })).toEqual([])
    expect(await told(work, { rate_limits_available: true, rate_limits: null })).toBeNull()
    expect(await told(codex, 'nonsense')).toBeNull()
  })
  test('asks the program of that account and keeps its limits for that sign-in alone, and only while it lasts', async () => {
    asked.answer = CLAUDE
    await usage.look(work)
    const home = ai.logins[work.id]?.split('/')[1]
    expect(asked.calls).toEqual([{ command: 'ai_cli_usage', args: { tool: 'claude-code', home } }])
    expect(home).toHaveLength(36)
    expect(usage.of(work.id)?.map((one) => one.used)).toEqual([92])
    plans.signedOut(ai.logins[work.id]!)
    expect(usage.of(work.id)).toBeUndefined()
    await anew()
    expect(usage.of(work.id)).toBeUndefined()
  })
  test('asks a program once at a time, and whoever asks meanwhile gets that answer', async () => {
    asked.answer = CLAUDE
    const both = await Promise.all([usage.look(work), usage.look(work)])
    expect(asked.calls).toHaveLength(1)
    expect(both[0]).toEqual(both[1])
    await usage.look(work)
    expect(asked.calls).toHaveLength(2)
  })
  test('shows no figure past its reset, and none that is hours old', async () => {
    const soon = { utilization: 100, resets_at: '2026-11-12T12:02:00Z' }
    await told(work, { rate_limits: { ...CLAUDE.rate_limits, five_hour: soon } })
    expect(usage.of(work.id)?.map((one) => one.used)).toEqual([100, 92])
    vi.setSystemTime('2026-11-12T12:03:00Z')
    expect(usage.of(work.id)?.map((one) => one.used)).toEqual([92])
    vi.setSystemTime('2026-11-12T15:00:00Z')
    expect(usage.of(work.id)).toBeUndefined()
  })
  test('that fails leaves no older figure behind', async () => {
    await told(work, CLAUDE)
    expect(await told(work, new Error('offline'))).toBeNull()
    expect(usage.of(work.id)).toBeNull()
  })
  test('finds no limits for an API key, and none it could tell for a plan whose program does not say', async () => {
    expect(await usage.look({ id: 'anthropic', kind: 'anthropic' })).toEqual([])
    expect(await usage.look({ id: 'gemini-cli', kind: 'gemini-cli' })).toBeNull()
    expect(asked.calls).toEqual([])
    asked.answer = new Error('chatgpt authentication required')
    const out = 'Logged in using an API key - sk-'
    asked.standing = { program: '/bin/codex', code: 0, out, err: '', timedOut: false }
    expect(await usage.look(codex)).toEqual([])
  })
})
