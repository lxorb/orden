import { describe, expect, test } from 'vitest'
import { type Accounts, accountsIn, accountsOf, accountsText, activated, actives, activeOf } from './accounts'
import { added, defaulted, defaultOf, isActive, merged, migrated } from './accounts'
import { NONE, removed, resolve, updated, used, vendors } from './accounts'
import { CLAUDE, GEMINI, OPENAI, type ProviderKind } from './kinds'

const ids = (state: Accounts) => state.accounts.map((one) => one.id).join(' ')
function made(...kinds: ProviderKind[]): Accounts {
  return kinds.reduce((state, kind) => added(state, kind).state, NONE)
}
describe('who serves an account', () => {
  test('is its maker, whichever road leads there, and each compatible server is one of its own', () => {
    const served = made('compatible', 'gemini-cli', 'gemini', 'codex', 'chatgpt', 'openai', 'claude-code', 'anthropic')
    const by = [CLAUDE, OPENAI, GEMINI, 'compatible-1'].map((vendor) =>
      ids({ ...served, accounts: accountsOf(served, vendor) }),
    )
    expect(by).toEqual(['claude-code anthropic', 'codex chatgpt openai', 'gemini-cli gemini', 'compatible-1'])
    expect(vendors(served)).toEqual([CLAUDE, OPENAI, GEMINI, 'compatible-1'])
  })
})
describe('adding accounts', () => {
  test('the first of a kind keeps the id it always had, the next are counted', () => {
    const state = made('claude-code', 'anthropic', 'openai', 'anthropic', 'compatible', 'openai')
    expect(ids(state)).toBe('claude-code anthropic openai anthropic-2 compatible-1 openai-2')
  })
  test('a second account of a program has a home of its own, the first is the reader’s', () => {
    const state = made('claude-code', 'claude-code', 'codex', 'codex', 'gemini-cli', 'gemini-cli')
    expect(ids(state)).toBe('claude-code claude-code-2 codex codex-2 gemini-cli gemini-cli-2')
    expect(state.accounts.map((one) => one.own ?? false)).toEqual([false, true, false, true, false, true])
    expect(accountsIn(JSON.parse(accountsText(state)))).toEqual(state)
  })
  test('a ChatGPT sign-in is one per installation', () => {
    const once = added(NONE, 'chatgpt')
    const twice = added(once.state, 'chatgpt')
    expect(twice.state.accounts).toHaveLength(1)
    expect(twice.account.id).toBe('chatgpt')
  })
})
describe('one active account per provider', () => {
  const state = activated(made('claude-code', 'anthropic', 'codex', 'openai'), 'openai')
  test('Claude and OpenAI are active side by side', () => {
    expect(actives(state).map((one) => one.id)).toEqual(['claude-code', 'openai'])
  })
  test('making one active leaves the other provider alone', () => {
    const next = activated(state, 'anthropic')
    expect(next.active).toEqual({ [CLAUDE]: 'anthropic', [OPENAI]: 'openai' })
    expect(isActive(next, 'anthropic')).toBe(true)
    expect(isActive(next, 'claude-code')).toBe(false)
  })
  test('any id of a provider answers with its active account', () => {
    expect(resolve(state, 'codex')?.id).toBe('openai')
    expect(resolve(state, OPENAI)?.id).toBe('openai')
    expect(resolve(state, 'anthropic')?.id).toBe('claude-code')
    expect(resolve(state, 'gone')).toBeNull()
  })
  test('taking the active one away hands its provider to the next', () => {
    const next = removed(state, 'claude-code')
    expect(activeOf(next, CLAUDE)?.id).toBe('anthropic')
    expect(next.active[CLAUDE]).toBe('anthropic')
  })
  test('taking the last one away forgets the provider everywhere', () => {
    const local = added(state, 'compatible').state
    const chosen = used(defaulted(local, 'compatible-1'), 'rewrite', 'compatible-1')
    const next = removed(chosen, 'compatible-1')
    expect(vendors(next)).toEqual([CLAUDE, OPENAI])
    expect(next.uses).toEqual({})
    expect(next.defaultVendor).toBe(CLAUDE)
  })
})
describe('the default and the features', () => {
  const state = made('claude-code', 'anthropic', 'codex')
  test('exactly one account is the default, whichever is made it', () => {
    const all = made('claude-code', 'claude-code', 'anthropic', 'codex', 'gemini')
    expect(defaultOf(all)?.id).toBe('claude-code')
    for (const one of all.accounts) {
      const next = defaulted(all, one.id)
      expect(defaultOf(next)?.id).toBe(one.id)
      expect(next.accounts.filter((other) => defaultOf(next)?.id === other.id)).toHaveLength(1)
    }
  })
  test('removing the default hands it to another account', () => {
    const next = removed(defaulted(state, 'codex'), 'codex')
    expect(defaultOf(next)?.id).toBe('claude-code')
    expect(defaultOf(NONE)).toBeNull()
  })
  test('a feature asks a provider, by any of its ids', () => {
    expect(used(state, 'rewrite', 'codex').uses).toEqual({ rewrite: OPENAI })
    expect(used(used(state, 'rewrite', 'codex'), 'rewrite', '').uses).toEqual({})
  })
})
describe('kept and read back', () => {
  test('what is written reads back the same', () => {
    const state = used(activated(made('anthropic', 'anthropic', 'openai'), 'anthropic-2'), 'block', 'openai')
    const changed = updated(state, 'anthropic-2', { name: 'Work', model: 'opus' })
    expect(accountsIn(JSON.parse(accountsText(changed)))).toEqual(changed)
  })
  test('nothing that is not an account is let in', () => {
    const read = accountsIn({
      accounts: [
        { id: 'anthropic', kind: 'anthropic', name: '', model: 'x' },
        { id: 'anthropic', kind: 'anthropic', name: 'twice', model: '' },
        { id: '../etc', kind: 'openai', name: '' },
        { id: 'x', kind: 'mistral', name: '' },
        { id: 'y', kind: 'toString', name: '' },
        { id: 'z', kind: 'constructor', name: '' },
        { id: 'openai', kind: 'openai', name: '', own: true },
        'nonsense',
      ],
      active: { claude: 'nobody', openai: 7 },
      defaultVendor: 'nobody',
    })
    expect(ids(read)).toBe('anthropic openai')
    expect(read.strange?.map((one) => one.id)).toEqual(['x', 'y', 'z'])
    expect(accountsIn(JSON.parse(accountsText(read)))).toEqual(read)
    expect(read.accounts[1]?.own).toBeUndefined()
    expect(read.active).toEqual({ [CLAUDE]: 'anthropic', [OPENAI]: 'openai' })
    expect(read.defaultVendor).toBe(CLAUDE)
  })
})
describe('from what the window kept before', () => {
  const old = {
    providers: [
      { id: 'claude-code', kind: 'claude-code', name: '', model: '' },
      { id: 'anthropic', kind: 'anthropic', name: '', model: 'claude-opus-5-5' },
      { id: 'codex', kind: 'codex', name: '', model: '' },
      {
        id: 'compatible-1',
        kind: 'compatible',
        name: 'Ollama',
        baseUrl: 'http://localhost:11434',
        model: 'llama',
      },
    ],
    defaultId: 'anthropic',
    uses: { ask: 'claude-code', rewrite: 'compatible-1', quick: 'codex' },
  }
  test('every row keeps its id, the default row is its provider’s active one, and each feature asks its provider', () => {
    const state = migrated(old)
    expect(state.accounts).toEqual(old.providers)
    expect(state.active).toEqual({ [CLAUDE]: 'anthropic', [OPENAI]: 'codex', 'compatible-1': 'compatible-1' })
    expect(state.defaultVendor).toBe(CLAUDE)
    expect(state.uses).toEqual({ ask: CLAUDE, rewrite: 'compatible-1', quick: OPENAI })
    expect(migrated(undefined)).toEqual(NONE)
  })
  test('the other profile brings only the rows that are not there yet', () => {
    const kept = migrated(old)
    const other = migrated({
      providers: [
        { id: 'anthropic', kind: 'anthropic', name: 'changed', model: '' },
        { id: 'openai', kind: 'openai', name: '', model: 'gpt-6-astra' },
      ],
      defaultId: 'openai',
    })
    const both = merged(kept, other)
    expect(ids(both)).toBe(`${ids(kept)} openai`)
    expect(both.accounts[1]?.name).toBe('')
    expect(both.active).toEqual(kept.active)
    expect(merged(kept, NONE)).toBe(kept)
  })
})
