import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Grant, Scope } from '../../../agent-protocol/src/api'
import { CATEGORY_WORDS, SCOPE_GROUPS, SCOPE_WORDS } from './words'
import {
  reaches,
  sidebars,
  sitesOf,
  trifecta,
  withEverySpace,
  withLimit,
  withListed,
  withName,
  withoutAlways,
  withScope,
  withSite,
  withSpace,
} from './grant'

const own = (): Grant => ({
  id: 'claude-code',
  name: 'Claude Code',
  client: 'Claude Code',
  scopes: ['context', 'notes.read', 'browser'],
  spaces: 'all',
  sites: {},
  scripts: [],
  mode: 'unsupervised',
  asks: {},
  always: {},
  programs: [],
  limits: { tabs: 4, calls: 600, navigations: 60, memory: 0 },
  created: 1,
})
const only = (...scopes: Scope[]): Grant => ({ ...own(), scopes })
it('every right of an agent has one switch', () => {
  expect(SCOPE_GROUPS.flatMap((one) => one.scopes).sort()).toEqual(Object.keys(SCOPE_WORDS).sort())
})
describe('a switch means what it says', () => {
  it('brings what a scope needs when it is turned on', () => {
    expect(withScope(only(), 'notes.write', true).scopes).toEqual(['notes.write', 'notes.read'])
    expect(withScope(only(), 'workspace.focus', true).scopes).toEqual(['workspace.focus', 'workspace'])
    expect(withScope(only(), 'browser.storage', true).scopes).toEqual(['browser.storage', 'browser.reader'])
    expect(withScope(only(), 'browser.script', true).scopes).toEqual(['browser.script', 'browser'])
    expect(withScope(only('browser.reader'), 'browser.script', true).scopes).toEqual([
      'browser.reader',
      'browser.script',
    ])
    expect(withScope(only('browser.storage'), 'time', true).scopes).toEqual(['browser.storage', 'time'])
  })
  it('takes what needed a scope when it is turned off', () => {
    expect(withScope(only('notes.read', 'notes.write'), 'notes.read', false).scopes).toEqual([])
    expect(withScope(only('browser', 'browser.reader', 'browser.script'), 'browser', false).scopes).toEqual([
      'browser.reader',
      'browser.script',
    ])
    expect(
      withScope(only('browser', 'browser.reader', 'browser.script', 'browser.storage'), 'browser.reader', false).scopes,
    ).toEqual(['browser', 'browser.script'])
    expect(withScope(only('browser', 'browser.network'), 'browser', false).scopes).toEqual([])
  })
  it('never holds a scope twice', () => {
    const grant = withScope(withScope(only('terminal'), 'context', true), 'context', true)
    expect(grant.scopes).toEqual(['terminal', 'context'])
  })
})
describe('the AI sidebar’s own agents', () => {
  it('are told apart by the name the crate gives them, and ask as their thread’s mode says', () => {
    expect(sidebars({ ...own(), client: 'Orden Claude' })).toBe(true)
    expect(sidebars(own())).toBe(false)
    expect(sidebars({ ...own(), id: 'orden-notes' })).toBe(false)
  })
})
describe('the rest of a grant', () => {
  it('names itself, but never with nothing', () => {
    expect(withName(own(), '  Research  ').name).toBe('Research')
    expect(withName(own(), '   ').name).toBe('Claude Code')
  })
  it('holds a limit to what a slider could say', () => {
    expect(withLimit(own(), 'tabs', 12).limits.tabs).toBe(8)
    expect(withLimit(own(), 'calls', 95).limits.calls).toBe(120)
    expect(withLimit(own(), 'navigations', 0).limits.navigations).toBe(10)
    expect(withLimit(own(), 'memory', 5000).limits.memory).toBe(5120)
    expect(withLimit(own(), 'memory', 99999).limits.memory).toBe(32768)
  })
  it('sets no memory ceiling unless the reader does', () => {
    expect(own().limits.memory).toBe(0)
    const set = withLimit(own(), 'memory', 4096)
    expect(set.limits.memory).toBe(4096)
    expect(withLimit(set, 'memory', 0).limits.memory).toBe(0)
    const crate = readFileSync(
      fileURLToPath(new URL('../../../../../src-tauri/crates/agent-web/src/memory.rs', import.meta.url)),
      'utf8',
    )
    expect(crate).not.toMatch(/const CEILING/)
    expect(crate).toMatch(/if ceiling == 0 \{\s*return None;/)
  })
  it('leaves every space for the spaces there are, then one at a time', () => {
    const some = withEverySpace(own(), false, ['Work', 'Home'])
    expect(some.spaces).toEqual(['Work', 'Home'])
    expect(reaches(some, 'Home')).toBe(true)
    const less = withSpace(some, 'Home', false)
    expect(reaches(less, 'Home')).toBe(false)
    expect(withSpace(less, 'Home', true).spaces).toEqual(['Work', 'Home'])
    expect(withSpace(own(), 'Home', false).spaces).toBe('all')
    expect(withEverySpace(less, true, []).spaces).toBe('all')
  })
  it('keeps one rule a site, and lists every site once with its answers', () => {
    const grant = withSite(withSite(own(), 'bank.example', 'deny'), 'bank.example', 'agent-store')
    expect(grant.sites).toEqual({ 'bank.example': 'agent-store' })
    const always = {
      ...grant,
      always: { 'shop.example': ['paying' as const], 'bank.example': ['sending' as const] },
    }
    expect(sitesOf(always)).toEqual([
      { site: 'bank.example', rule: 'agent-store', always: ['sending'] },
      { site: 'shop.example', rule: null, always: ['paying'] },
    ])
    expect(withSite(grant, 'bank.example', null).sites).toEqual({})
  })
  it('takes an "always" back, and the site with its last one', () => {
    const grant = { ...own(), always: { 'shop.example': ['paying' as const, 'sending' as const] } }
    const one = withoutAlways(grant, 'shop.example', 'paying')
    expect(one.always).toEqual({ 'shop.example': ['sending'] })
    expect(withoutAlways(one, 'shop.example', 'sending').always).toEqual({})
  })
  it('adds a word to a list once, and takes it away', () => {
    const grant = withListed(withListed(own(), 'programs', ' git ', true), 'programs', 'git', true)
    expect(grant.programs).toEqual(['git'])
    expect(withListed(grant, 'programs', 'git', false).programs).toEqual([])
    expect(withListed(own(), 'scripts', '   ', true).scripts).toEqual([])
  })
})
describe('the trifecta', () => {
  it('is notes and a browser in the reader’s store, together', () => {
    expect(trifecta(own())).toBe(true)
    expect(trifecta(only('notes.read', 'browser'))).toBe(true)
    expect(trifecta(only('context', 'browser.reader'))).toBe(true)
  })
  it('is not either leg alone', () => {
    expect(trifecta(only('notes.read', 'notes.write', 'tree'))).toBe(false)
    expect(trifecta(only('browser', 'browser.reader'))).toBe(false)
    expect(trifecta(withScope(own(), 'notes.read', false))).toBe(true)
    expect(trifecta(withScope(withScope(own(), 'notes.read', false), 'context', false))).toBe(false)
  })
})
describe('the questions an agent is asked', () => {
  it('names every category the crate asks under', () => {
    const verbs = readFileSync(
      fileURLToPath(new URL('../../../../../src-tauri/crates/agents/src/verbs.rs', import.meta.url)),
      'utf8',
    )
    const body = /pub enum Category \{([^}]*)\}/.exec(verbs)?.[1] ?? ''
    const crate = [...body.matchAll(/(\w+),/g)].map((one) =>
      (one[1] ?? '').replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase(),
    )
    expect(crate).toContain('tools')
    expect(Object.keys(CATEGORY_WORDS).sort()).toEqual([...crate].sort())
    expect(CATEGORY_WORDS.tools).toBe('Tools from MCP servers')
  })
})
