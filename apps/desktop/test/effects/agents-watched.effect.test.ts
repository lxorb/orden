import { mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import AgentSession from '../../src/lib/agents/src/ui/AgentSession.svelte'
import { ended, start, started } from '../../src/lib/agents/src/ui/live.svelte'
import { FakeCrate } from '../../src/lib/agents/src/fake'
import { agentMarks, workspace } from '../../src/lib/workspace/src/api'
import { settle } from './settle'

let fake: FakeCrate
beforeEach(async () => {
  fake = new FakeCrate()
  void fake.hear(start(fake))
  await settle()
  fake.connect('Claude Code')
})
afterEach(() => {
  ended()
  document.body.replaceChildren()
})
const stopped = () => ['t1', 't2'].map((tab) => agentMarks.on[tab]?.stopped)
test('Stop on a tab stops its agent alone, the stop key stops them all, and only the reader resumes', async () => {
  fake.connect('Codex')
  fake.act('claude-code', 't1', 'browser_click')
  fake.act('codex', 't2', 'browser_type')
  await settle()
  expect(fake.stopKey).toBe('Control+Alt+Shift+K')
  expect(stopped()).toEqual([false, false])
  agentMarks.act?.('t1', 'stop')
  await settle()
  expect(fake.asked.at(-1)).toEqual({ command: 'stop', args: ['claude-code'] })
  expect(stopped()).toEqual([true, false])
  agentMarks.act?.('t1', 'resume')
  await settle()
  expect(stopped()).toEqual([false, false])
  await fake.stop()
  await settle()
  expect(stopped()).toEqual([true, true])
  agentMarks.act?.('t1', 'resume')
  await settle()
  expect(fake.asked.at(-1)).toEqual({ command: 'resume', args: [undefined] })
})
test('the session names what the agent does and where, and its question goes with the answer', async () => {
  const tab = fake.open('claude-code', 'https://shop.example/', 'Shop')
  fake.act('claude-code', tab.id, 'browser_click')
  const asked = fake.ask('claude-code', 'paying', 'Place order on shop.example', { site: 'shop.example', tab: 't1' })
  const panel = mount(AgentSession, { target: document.body, props: { agent: 'claude-code' } })
  onTestFinished(() => unmount(panel, { outro: false }))
  await settle()
  expect([...document.querySelectorAll('.doing .fact')].map((one) => one.textContent)).toEqual(['Pressing', 'Shop'])
  expect(agentMarks.waiting).toBe(1)
  expect(document.querySelector('.question')?.textContent).toContain('Place order on shop.example')
  document.querySelector<HTMLButtonElement>('.question .always')?.click()
  await settle()
  expect(fake.asked.find((one) => one.command === 'answer')?.args).toEqual([asked.id, true, true])
  expect(document.querySelector('.question')).toBeNull()
  document.querySelector<HTMLButtonElement>('.head .orden-glyph')?.click()
  await settle()
  expect(fake.asked.filter((one) => one.command === 'stop')).toEqual([{ command: 'stop', args: ['claude-code'] }])
})
test('an agent wanting to connect is asked about, and one that asks nothing shows its tab behind the reader', async () => {
  const asked = fake.ask('', 'pairing', 'Codex')
  await settle()
  const bubble = document.querySelector('.pairing')
  expect(bubble?.textContent).toContain('Codex wants to connect')
  ;[...(bubble?.querySelectorAll('button') ?? [])].at(-1)?.click()
  await settle()
  expect(fake.asked.find((one) => one.command === 'answer')?.args).toEqual([asked.id, true, false])
  workspace.openBlank('Reading', '# Reading')
  const reading = workspace.activeTabId
  const tab = fake.open('claude-code', 'https://shop.example/', 'Shop')
  fake.granted('claude-code', 'showing', 'Show Shop', tab.id)
  await settle()
  await vi.waitFor(() => expect(fake.asked.find((one) => one.command === 'adopt')?.args[0]).toBe(tab.id))
  expect(workspace.activeTabId).toBe(reading)
})
test('a step asked of the reader stands on its tab until it is answered', async () => {
  fake.act('claude-code', 't1', 'browser_click')
  const asked = fake.ask('claude-code', 'takeover', 'Sign in to the bank', { tab: 't1' })
  await settle()
  expect(agentMarks.takeovers.t1).toEqual({ id: asked.id, reason: 'Sign in to the bank' })
  await started().answer(asked, true)
  await settle()
  expect(agentMarks.takeovers.t1).toBeUndefined()
})
