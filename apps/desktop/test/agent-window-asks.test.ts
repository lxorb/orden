import { needPort, NEVER_OVER, type NoticeLead } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import { callerOf } from '../src/lib/automation/src/api'
import type { Notice } from '../src/lib/notify/src/api'

type Args = Record<string, unknown>
const asked: { command: string; args: Args }[] = []
let answer: unknown = {}
vi.mock('../src/lib/platform/src/tauri', () => ({
  invoke: (command: string, args: Args = {}) => {
    asked.push({ command, args })
    return Promise.resolve(answer)
  },
}))
const copied: string[] = []
vi.mock('../src/lib/ui-controls/src/clipboard', () => ({
  copyText: (text: string) => Promise.resolve(text !== 'refused' && copied.push(text) > 0),
}))
const shown: Notice[] = []
vi.mock('../src/lib/notify/src/api', () => ({
  notify: (title: string, body: string, tag: string, lead: NoticeLead) => shown.push({ title, body, tag, lead }),
}))
const opened: string[] = []
vi.mock('../src/lib/workspace/src/api', () => ({
  openAgentSession: (agent: string) => opened.push(agent),
}))
await import('../src/lib/notice-ports')
const { clipboard } = await import('../src/lib/agent-host/src/clipboard')
const caller = (mode: string) =>
  callerOf({ id: 'claude', name: 'Claude', scopes: ['clipboard'], mode }, undefined, { run: 1, of: 'this call' })
vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('what was copied') } })
beforeEach(() => {
  for (const one of [asked, copied, shown, opened]) one.length = 0
  answer = { status: 'ok', result: {} }
})
test('the clipboard is read as words not the reader’s, and written only once the reader said yes', async () => {
  const use = (args: Args, mode = 'unsupervised') =>
    clipboard({ verb: 'system_clipboard', args, caller: caller(mode), over: NEVER_OVER })
  expect(await use({ op: 'read' })).toMatchObject({ result: { text: 'what was copied' }, untrusted: 'clipboard' })
  expect(await use({ op: 'write', text: 'hi' })).toMatchObject({ result: { written: 2 } })
  expect([copied, asked]).toEqual([['hi'], []])
  await expect(use({ op: 'write', text: 'refused' })).rejects.toMatchObject({ code: 'failed' })
  answer = { status: 'needs_approval', approval: 'a1', summary: 'Copy' }
  await expect(use({ op: 'write', text: 'no' }, 'confirm')).rejects.toMatchObject({ approval: 'a1' })
  expect(copied).toEqual(['hi'])
  expect(asked).toMatchObject([{ command: 'agents_ask', args: { category: 'writing', call: { of: 'this call' } } }])
  await expect(use({ op: 'paste' })).rejects.toMatchObject({ code: 'bad_arguments' })
})
test('words typed in the notification of an agent’s question answer it, and one that is over, or a lead this version does not know, gives them back (lxorb/orden-issues#2983)', async () => {
  const notices = needPort('notices')
  const question = { to: 'agent', agent: 'claude', question: 'ask_1' } as const
  answer = true
  expect(await notices.reply(question, 'Ada', 'p1')).toBe(true)
  expect(asked).toEqual([{ command: 'agents_reply', args: { id: 'ask_1', answer: 'Ada' } }])
  expect(shown).toEqual([])
  answer = false
  for (const lead of [question, { to: 'calendar' } as unknown as NoticeLead]) {
    expect(await notices.reply(lead, 'late', 'p2')).toBe(true)
    expect(shown.pop()).toEqual({ title: 'Not sent', body: 'late', tag: 'unsent-p2', lead })
    notices.open(lead)
  }
  expect(opened).toEqual(['claude'])
})
