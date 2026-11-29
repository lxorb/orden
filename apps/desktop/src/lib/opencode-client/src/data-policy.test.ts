import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import policy from './data-policy.json'

const shelf = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => shelf.get(key) ?? null,
  setItem: (key: string, value: string) => void shelf.set(key, value),
  removeItem: (key: string) => void shelf.delete(key),
})
const load = async () => {
  vi.resetModules()
  return import('./data-policy.svelte')
}
const free = { input: 0, output: 0 }
const paid = { input: 3, output: 15 }
beforeEach(() => shelf.clear())
describe('the data policy of OpenCode Zen models (lxorb/orden-issues#1868)', () => {
  test('names its source and the day it was checked', async () => {
    expect(policy.source).toBe('https://opencode.ai/docs/zen/')
    expect(policy.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect((await load()).policySource).toBe('OpenCode Zen terms, 29 November 2026')
  })
  test('hides the free models whose provider may keep or train on prompts, and the ones that say nothing', async () => {
    const { keepsOf } = await load()
    for (const id of [
      'big-pickle',
      'tidepool-alpha-free',
      'seaglass-alpha-free',
      'iceman-free',
      'flint-40b-free',
      'nemotron-3.5-lightning-free',
      'nemotron-3.5-super-vl-free',
      'mimo-v2.6-flash-free',
      'jev-1.13-free',
    ])
      expect(keepsOf('opencode', { id, cost: free }), id).toBeTruthy()
    expect(keepsOf('opencode', { id: 'iceman-free', cost: free })).toBe(
      'Kept and used to improve the model during its free period.',
    )
    expect(keepsOf('opencode', { id: 'mimo-v2.6-flash-free', cost: free })).toBe('Not stated.')
  })
  test('keeps zero-retention and no-training models in the normal list', async () => {
    const { keepsOf } = await load()
    for (const id of ['deepseek-v4.1-flash-free', 'hy4-flash-free', 'beam-free'])
      expect(keepsOf('opencode', { id, cost: free }), id).toBeNull()
  })
  test('counts a free Zen model it does not know as not stated, and leaves paid ones and other providers alone', async () => {
    const { keepsOf } = await load()
    expect(keepsOf('opencode', { id: 'pebble-free', cost: free })).toBe('Not stated.')
    expect(keepsOf('opencode', { id: 'pebble-free' })).toBe('Not stated.')
    expect(keepsOf('opencode', { id: 'claude-sonnet-5', cost: paid })).toBeNull()
    expect(keepsOf('opencode', { id: 'claude-sonnet-5' })).toBeNull()
    expect(keepsOf('openrouter', { id: 'big-pickle', cost: free })).toBeNull()
    expect(keepsOf('ollama', { id: 'llama', cost: free })).toBeNull()
  })
  test('the switch is off at first and remembers itself and the models already shown the notice', async () => {
    const first = await load()
    expect(first.keeping.shown).toBe(false)
    first.keeping.show(true)
    first.keeping.saw('opencode/big-pickle')
    first.keeping.saw('opencode/big-pickle')
    const again = await load()
    expect(again.keeping.shown).toBe(true)
    expect(again.keeping.seen).toEqual(['opencode/big-pickle'])
  })
  test('the bump workflow warns of free Zen models with no policy and of listed ones that left', () => {
    const at = mkdtempSync(join(tmpdir(), 'policy-'))
    const catalogue = join(at, 'api.json')
    const listed = Object.keys(policy.models).filter((id) => id !== 'iceman-free')
    const models = Object.fromEntries([
      ...listed.map((id) => [id, { id, name: id, cost: free }]),
      ['pebble-free', { id: 'pebble-free', name: 'Pebble Free', cost: free }],
      ['old-free', { id: 'old-free', name: 'Old Free', cost: free, status: 'deprecated' }],
      ['claude-sonnet-5', { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', cost: paid }],
    ])
    writeFileSync(catalogue, JSON.stringify({ opencode: { models } }))
    const summary = join(at, 'summary.md')
    const script = join(import.meta.dirname, '../../../../../../scripts/opencode.mjs')
    const ran = spawnSync(process.execPath, [script, 'policy', catalogue], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
    })
    expect(ran.status).toBe(0)
    expect(ran.stdout.trim().split('\n')).toEqual([
      '::warning title=OpenCode data policy::Pebble Free (pebble-free) is free on OpenCode Zen and has no data policy in data-policy.json',
      '::warning title=OpenCode data policy::iceman-free is in data-policy.json but not a free model in the catalogue',
    ])
    expect(readFileSync(summary, 'utf8')).toContain('- Pebble Free (pebble-free)')
  })
})
