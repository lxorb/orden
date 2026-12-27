import { needPort, NEVER_OVER, type NoticeLead, providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { answeredWithin, callerOf, stopHeard } from '../src/lib/automation/src/api'
import { hearAgents, tellAgents } from '../src/lib/automation/test/fakes'
import type { Notice } from '../src/lib/notify/src/api'

type Args = Record<string, unknown>
const asked: { command: string; args: Args }[] = []
let answer: Args = {}
vi.mock('../src/lib/platform/src/tauri', () => ({
  invoke: (command: string, args: Args = {}) => {
    asked.push({ command, args })
    return Promise.resolve(answer)
  },
}))
const copied: string[] = []
vi.mock('../src/lib/ui-controls/src/clipboard', () => ({
  copyText: (text: string) => Promise.resolve(void copied.push(text)),
}))
const shown: Notice[] = []
const unshown: string[] = []
vi.mock('../src/lib/notify/src/api', () => ({
  notify: (title: string, body: string, tag: string, lead: NoticeLead) => shown.push({ title, body, tag, lead }),
  show: (one: Notice) => shown.push(one),
  unshow: (tag: string) => unshown.push(tag),
}))
const opened: string[] = []
vi.mock('../src/lib/workspace/src/api', () => ({
  openAgentSession: (agent: string) => opened.push(agent),
}))
await import('../src/lib/notice-ports')
const { clipboard } = await import('../src/lib/agent-host/src/clipboard')
const { askReader } = await import('../src/lib/agent-host/src/ask')
const { asking } = await import('../src/lib/agents/src/api')
vi.mock('../src/lib/automation/src/agent-events', async () => ({
  hearAgents: (await import('../src/lib/automation/test/fakes')).hearAgents,
}))
void hearAgents(stopHeard)
providePort('agents.reader', {
  knows: (agent, id, thread) => Promise.resolve(asking.knows(agent, id, thread)),
  waiting: (agent) => Promise.resolve(asking.of(agent).length),
  ask: (question) => Promise.resolve(asking.ask({ ...question, choices: [...question.choices] }).id),
  answer: (id, words) => asking.answer(id, words),
  heard: (id, patience, signal) => asking.heard(id, patience, signal),
  asked: (on) => Promise.resolve(asking.onAsked(on)),
  gone: (id, signal) => asking.gone(id, signal),
})
const call = (verb: string, args: Args, mode = 'unsupervised', over = NEVER_OVER) => ({
  verb,
  args,
  caller: callerOf({ id: 'claude', name: 'Claude', scopes: ['clipboard', 'ask'], mode }, undefined, {
    run: 1,
    of: 'this call',
  }),
  over,
})
const ask = (args: Args) =>
  answeredWithin(callerOf({ id: 'claude' }), null, (over) => askReader(call('ask_reader', args, undefined, over)))
const NAME = { kind: 'text', message: 'Name?' }
const DEPLOY = { kind: 'choice', message: 'Deploy?', choices: ['Yes', 'No'] }
const refused = { code: 'bad_arguments' }
async function open(args: Args) {
  const said = ask(args)
  said.catch(() => undefined)
  await vi.waitFor(() => expect(asking.of('claude')).toHaveLength(1))
  return { said, id: asking.of('claude')[0]?.id ?? '' }
}
vi.stubGlobal('navigator', { clipboard: { readText: () => Promise.resolve('what was copied') } })
beforeEach(() => {
  for (const one of [asked, copied, shown, unshown, opened]) one.length = 0
  for (const one of asking.of('claude')) asking.answer(one.id, null)
  answer = { status: 'ok', result: {} }
})
test('the clipboard is read as words not the reader’s, and written only once the reader said yes', async () => {
  const use = (args: Args, mode?: string) => clipboard(call('system_clipboard', args, mode))
  expect(await use({ op: 'read' })).toMatchObject({ result: { text: 'what was copied' }, untrusted: 'clipboard' })
  expect(await use({ op: 'write', text: 'hi' })).toMatchObject({ result: { written: 2 } })
  expect([copied, asked]).toEqual([['hi'], []])
  answer = { status: 'needs_approval', approval: 'a1', summary: 'Copy' }
  await expect(use({ op: 'write', text: 'no' }, 'confirm')).rejects.toMatchObject({ approval: 'a1' })
  expect(copied).toEqual(['hi'])
  expect(asked).toMatchObject([{ command: 'agents_ask', args: { category: 'writing', call: { of: 'this call' } } }])
  await expect(use({ op: 'paste' })).rejects.toMatchObject(refused)
})
describe('a question put to the reader', () => {
  test('is answered in the session its notification opens, or in the notification; a notice needs no answer', async () => {
    expect(await ask({ kind: 'notice', message: 'Built' })).toMatchObject({ result: { shown: true } })
    expect(shown[0]).toMatchObject({ title: 'Claude', body: 'Built' })
    const choice = await open(DEPLOY)
    expect(asking.of('claude')).toMatchObject([{ kind: 'choice', choices: ['Yes', 'No'] }])
    if (shown[1]?.lead) needPort('notices').open(shown[1].lead)
    expect(opened).toEqual(['claude'])
    asking.answer(choice.id, 'Yes')
    expect(await choice.said).toMatchObject({ result: { answer: 'Yes' } })
    const line = await open(NAME)
    const lead = shown[2]?.lead
    if (!lead) throw new Error('the question leads nowhere')
    expect(await needPort('notices').reply(lead, 'Ada', 'p1')).toBe(true)
    expect(await line.said).toMatchObject({ result: { answer: 'Ada' } })
    expect(asking.of('claude')).toEqual([])
  })
  test('that is over, or that this version does not know, gives the reader back the words typed for it (lxorb/orden-issues#2983)', async () => {
    const notices = needPort('notices')
    const later = { to: 'calendar' } as unknown as NoticeLead
    for (const lead of [{ to: 'agent', agent: 'claude', question: 'gone' } as const, later]) {
      expect(await notices.reply(lead, 'late', 'p2')).toBe(true)
      expect(shown.pop()).toEqual({ title: 'Not sent', body: 'late', tag: 'unsent-p2', lead })
      notices.open(lead)
    }
    expect(opened).toEqual(['claude'])
  })
  test('ends with a stop or a pause of its agent and no other, and when the agent goes', async () => {
    for (const event of [
      { kind: 'stopped', closed: false },
      { kind: 'paused', agent: 'claude' },
    ] as const) {
      const { said, id } = await open(DEPLOY)
      tellAgents({ kind: 'paused', agent: 'codex' })
      expect(asking.of('claude')).toHaveLength(1)
      tellAgents(event)
      await expect(said).rejects.toMatchObject({ code: 'stopped' })
      expect(asking.of('claude')).toEqual([])
      expect(unshown.at(-1)).toBe(`ask-${id}`)
    }
    const { said } = await open(NAME)
    asking.keepOnly(new Set(['codex']))
    expect(await said).toMatchObject({ result: { dismissed: true } })
  })
  test('not answered in time is an id to ask about again, at most five at once, and only by its own agent', async () => {
    const ids: string[] = []
    for (let one = 0; one < 5; one++) {
      const said = (await ask({ ...NAME, wait_ms: 1 })) as { result: { id: string; waiting: boolean } }
      expect(said.result.waiting).toBe(true)
      ids.push(said.result.id)
    }
    await expect(ask({ ...NAME, wait_ms: 1 })).rejects.toMatchObject(refused)
    asking.answer(ids[0] ?? '', null)
    expect(await ask({ id: ids[0] })).toMatchObject({ result: { id: ids[0], dismissed: true } })
    expect(await ask({ ...NAME, wait_ms: 1 })).toMatchObject({ result: { waiting: true } })
    const theirs = asking.ask({ agent: 'codex', kind: 'text', message: 'Mine?', choices: [], placeholder: null })
    await expect(ask({ id: theirs.id })).rejects.toMatchObject(refused)
  })
  test.each([
    { ...DEPLOY, choices: [] },
    { ...DEPLOY, choices: Array.from({ length: 13 }, (_, one) => `${one}`) },
    { ...DEPLOY, choices: ['Yes', 'x'.repeat(201)] },
    { ...NAME, placeholder: 'x'.repeat(201) },
    { ...NAME, message: 'x'.repeat(2001) },
    { ...NAME, kind: 'shout' },
  ])('is refused past its limits (%#)', async (args) => {
    await expect(ask(args)).rejects.toMatchObject(refused)
    expect(asking.of('claude')).toEqual([])
  })
  test('is not the command line’s to put', async () => {
    const byHand = askReader({
      verb: 'ask_reader',
      args: { kind: 'notice', message: 'x' },
      caller: callerOf(null),
      over: NEVER_OVER,
    })
    await expect(byHand).rejects.toMatchObject({ code: 'by_hand' })
  })
})
