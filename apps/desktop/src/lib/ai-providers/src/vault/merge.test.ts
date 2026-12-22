import { describe, expect, test } from 'vitest'
import { activated, added, type Accounts, NONE, removed, updated, used } from '../accounts'
import { type Base, baseOf, type Contents, merged as mergedWith, type Side } from './merge'

const merged = (agreed: Base | null, here: Side, there: Side) =>
  mergedWith(agreed, here, there, { accounts: {}, keys: {} })
const side = (contents: Contents): Side => ({ contents, prints: { ...contents.keys } })
const two: Accounts = added(added(NONE, 'anthropic').state, 'anthropic').state
const start: Contents = { accounts: two, keys: { anthropic: 'sk-1' }, seen: {} }
const base = baseOf(start, { ...start.keys })
describe('two devices’ changes met', () => {
  test('a key typed on one and a switch on the other both stay', async () => {
    const here = side({ ...start, keys: { ...start.keys, 'anthropic-2': 'sk-2' } })
    const there = side({ ...start, accounts: activated(two, 'anthropic-2') })
    const { contents: met } = await merged(base, here, there)
    expect(met.keys).toEqual({ anthropic: 'sk-1', 'anthropic-2': 'sk-2' })
    expect(met.accounts.active.claude).toBe('anthropic-2')
  })
  test('an account removed on one stays removed, with its key', async () => {
    const here = side(start)
    const there = side({ accounts: removed(two, 'anthropic'), keys: {}, seen: {} })
    const { contents: met } = await merged(base, here, there)
    expect(met.accounts.accounts.map((one) => one.id)).toEqual(['anthropic-2'])
    expect(met.keys).toEqual({})
  })
  test('a change on both sides goes to this device’s', async () => {
    const here = side({ ...start, accounts: updated(two, 'anthropic', { name: 'Mine' }) })
    const there = side({ ...start, accounts: updated(two, 'anthropic', { name: 'Theirs' }) })
    expect((await merged(base, here, there)).contents.accounts.accounts[0]?.name).toBe('Mine')
  })
  test('what only the other changed comes in', async () => {
    const there = side({
      ...start,
      keys: { anthropic: 'sk-new' },
      seen: { anthropic: 'reader@example.com' },
    })
    const { contents: met } = await merged(base, side(start), there)
    expect(met.keys.anthropic).toBe('sk-new')
    expect(met.seen.anthropic).toBe('reader@example.com')
  })
  test('with nothing agreed yet, both sides’ accounts are kept and the other’s win', async () => {
    const here = side({
      accounts: added(NONE, 'openai').state,
      keys: { openai: 'sk-here' },
      seen: {},
    })
    const { contents: met } = await merged(null, here, side(start))
    expect(met.accounts.accounts.map((one) => one.id)).toEqual(['anthropic', 'anthropic-2', 'openai'])
    expect(met.keys).toEqual({ anthropic: 'sk-1', openai: 'sk-here' })
  })
  test('a different account under the same id on each side keeps both, with their keys, under the same new id in every window', async () => {
    const ollama = updated(added(NONE, 'compatible').state, 'compatible-1', {
      name: 'Ollama',
      baseUrl: 'http://localhost:11434/v1',
    })
    const router = updated(added(NONE, 'compatible').state, 'compatible-1', {
      name: 'OpenRouter',
      baseUrl: 'https://openrouter.ai/api/v1',
    })
    const here = side({
      accounts: used(ollama, 'chat', 'compatible-1'),
      keys: { 'compatible-1': 'sk-a' },
      seen: {},
    })
    const there = side({ accounts: router, keys: { 'compatible-1': 'sk-k' }, seen: {} })
    const { contents: met, moved } = await merged(null, here, there)
    const id = moved['compatible-1'] ?? ''
    expect(id).toMatch(/^compatible-[0-9a-f]{12}$/)
    expect((await merged(null, here, there)).moved).toEqual({ 'compatible-1': id })
    expect(met.accounts.accounts.map((one) => [one.id, one.name])).toEqual([
      ['compatible-1', 'OpenRouter'],
      [id, 'Ollama'],
    ])
    expect(met.keys).toEqual({ 'compatible-1': 'sk-k', [id]: 'sk-a' })
    expect(met.accounts.uses).toEqual({ chat: id })
  })
  test('a second account added on each side while apart keeps both', async () => {
    const here = side({ ...start, keys: { ...start.keys, 'anthropic-2': 'sk-here' } })
    const there = side({ ...start, keys: { ...start.keys, 'anthropic-2': 'sk-there' } })
    const one = baseOf({ ...start, accounts: added(NONE, 'anthropic').state }, { ...start.keys })
    const { contents: met, moved } = await merged(one, here, there)
    const id = moved['anthropic-2'] ?? ''
    expect(met.accounts.accounts.map((each) => each.id)).toEqual(['anthropic', 'anthropic-2', id])
    expect(met.keys).toEqual({ anthropic: 'sk-1', 'anthropic-2': 'sk-there', [id]: 'sk-here' })
  })
  test('the same account on both sides with nothing agreed stays one', async () => {
    const { contents: met, moved } = await merged(null, side(start), side(start))
    expect(moved).toEqual({})
    expect(met.accounts.accounts.map((one) => one.id)).toEqual(['anthropic', 'anthropic-2'])
    expect(met.keys).toEqual({ anthropic: 'sk-1' })
  })
})
