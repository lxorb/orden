import { describe, expect, it, vi } from 'vitest'
import { FakeCrate, thirdPartyGrant } from '../fake'
import { Grants } from '../grants.svelte'
import { withScope, withSite } from './grant'
import { AgentsPane } from './pane.svelte'

async function opened(fake: FakeCrate): Promise<AgentsPane> {
  const pane = new AgentsPane(fake)
  await pane.open()
  return pane
}
async function paired(...names: string[]) {
  const fake = new FakeCrate()
  for (const [at, name] of names.entries()) fake.connect(name, at + 1)
  return { fake, pane: await opened(fake) }
}
const HOUR = 60 * 60 * 1000
const NOW = Date.UTC(2026, 8, 30, 16)
function worked(): FakeCrate {
  const fake = new FakeCrate()
  fake.connect('Claude Code')
  fake.connect('Codex')
  fake.agents.push(thirdPartyGrant('nightly-backup', 'Nightly backup', 1))
  fake.called('claude-code', 'read_note', NOW - 5 * HOUR)
  fake.called('claude-code', 'search_notes', NOW - HOUR)
  fake.called('codex', 'read_note', NOW - 26 * HOUR)
  return fake
}
describe('the pane over the crate', () => {
  it('reads the agents, the program and when each last called', async () => {
    const pane = await opened(worked())
    expect(pane.ready).toBe(true)
    expect(pane.grants.map((one) => one.id)).toEqual(['claude-code', 'codex', 'nightly-backup'])
    expect(pane.program).toContain('orden.exe')
    expect([...pane.last]).toEqual([
      ['claude-code', NOW - HOUR],
      ['codex', NOW - 26 * HOUR],
    ])
    expect(pane.earlier).toBe(false)
  })
  it('writes a switch through the crate and reads back what it kept', async () => {
    const { fake, pane } = await paired('Claude Code')
    await pane.change('claude-code', (grant) => withScope(grant, 'settings', true))
    await pane.change('claude-code', (grant) => withSite(grant, 'bank.example', 'agent-store'))
    expect(fake.agents[0]?.scopes).toContain('settings')
    expect(fake.agents[0]?.sites).toEqual({ 'bank.example': 'agent-store' })
    expect(pane.grants).toEqual(fake.agents)
  })
  it('never drops an agent that paired while the pane was open', async () => {
    const { fake, pane } = await paired('Claude Code')
    fake.connect('Codex')
    await pane.change('claude-code', (grant) => withScope(grant, 'settings', true))
    expect(fake.agents.map((one) => one.id)).toEqual(['claude-code', 'codex'])
    expect(pane.grants.map((one) => one.id)).toEqual(['claude-code', 'codex'])
  })
  it('takes away no right back that another window took between its read and its write', async () => {
    const { fake, pane } = await paired('Claude Code')
    const other = new Grants(fake)
    const read = fake.read.bind(fake)
    fake.read = async () => {
      const grants = await read()
      fake.read = read
      await other.change('claude-code', (grant) => withScope(grant, 'files', false))
      return grants
    }
    await pane.change('claude-code', (grant) => withScope(grant, 'settings', true))
    expect(pane.error).toBeNull()
    expect(fake.agents[0]?.scopes).toContain('settings')
    expect(fake.agents[0]?.scopes).not.toContain('files')
  })
  it('shows every switch at once and ends on the crate’s answer', async () => {
    const { fake, pane } = await paired('Claude Code')
    const both = expect.arrayContaining(['browser.script', 'settings']) as unknown
    const first = pane.change('claude-code', (grant) => withScope(grant, 'browser.script', true))
    const second = pane.change('claude-code', (grant) => withScope(grant, 'settings', true))
    expect(pane.grants[0]?.scopes).toEqual(both)
    await first
    expect(pane.grants[0]?.scopes).toEqual(both)
    await second
    expect(fake.agents[0]?.scopes).toEqual(both)
    expect(fake.writes).toBe(2)
  })
  it('shows no list read before a switch over the switch', async () => {
    const { fake, pane } = await paired('Claude Code')
    fake.granted('', 'pairing', 'Codex', '')
    const done = pane.change('claude-code', (grant) => withScope(grant, 'settings', true))
    const seen = { over: false }
    void done.then(() => (seen.over = true))
    while (!seen.over) {
      expect(pane.grants[0]?.scopes).toContain('settings')
      await Promise.resolve()
    }
  })
  it('puts a switch back, with the reason, when the crate refuses it', async () => {
    const { fake, pane } = await paired('Claude Code')
    fake.failing = new Error('the agents cannot be read just now')
    await pane.change('claude-code', (grant) => withScope(grant, 'settings', true))
    expect(pane.error).toBe('the agents cannot be read just now')
    expect(pane.grants[0]?.scopes).not.toContain('settings')
  })
  it('removes an agent, and only that one', async () => {
    const { fake, pane } = await paired('Claude Code', 'Codex')
    await pane.change('claude-code', () => null)
    expect(fake.agents.map((one) => one.id)).toEqual(['codex'])
    expect(pane.grants.map((one) => one.id)).toEqual(['codex'])
  })
  it('says the token of an agent it made though the agents cannot be read after', async () => {
    const { fake, pane } = await paired()
    const token = await pane.mint('Nightly backup')
    expect(token).toHaveLength(64)
    expect(pane.grants.map((one) => one.id)).toEqual(['nightly-backup'])
    fake.read = () => Promise.reject(new Error('the agents cannot be read just now'))
    expect(await pane.mint('Another')).toHaveLength(64)
    expect(pane.error).toBe('the agents cannot be read just now')
  })
  it('hears a pairing and an agent at work', async () => {
    const { fake, pane } = await paired()
    fake.connect('Claude Code')
    fake.granted('', 'pairing', 'Claude Code', '')
    await vi.waitFor(() => expect(pane.grants.map((one) => one.id)).toEqual(['claude-code']))
    fake.act('claude-code', 'a1', 'read_note')
    expect(pane.last.get('claude-code')).toBeGreaterThan(0)
    pane.close()
    await Promise.resolve()
    pane.last.clear()
    fake.act('claude-code', 'a1', 'read_note')
    expect(pane.last.size).toBe(0)
  })
  it('clears one agent’s log and keeps the others', async () => {
    const fake = worked()
    const pane = await opened(fake)
    await pane.clearLog('claude-code')
    expect(pane.calls.map((one) => one.agent)).toEqual(['codex'])
    expect(pane.last.has('claude-code')).toBe(false)
    expect([...fake.logs.values()].flat()).toEqual([expect.objectContaining({ agent: 'codex' })])
  })
})
