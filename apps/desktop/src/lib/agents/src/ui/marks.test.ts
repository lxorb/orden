import { describe, expect, test } from 'vitest'
import type { AgentEvent, Overview } from '../../../agent-protocol/src/api'
import { ACTIVE_FOR } from '../../../agent-protocol/src/api'
import { askOf, nextLapse, wornAt } from './marks'
import { heard, nothing, overviewed, type Seen, wrote } from './seen'

const colour = (agent: string) => `colour-of-${agent}`
function after(events: AgentEvent[], at = 1000): Seen {
  const seen = nothing()
  for (const [index, event] of events.entries()) heard(seen, event, at + index)
  return seen
}
const acting: AgentEvent = { kind: 'acting', agent: 'claude', tab: 't1', verb: 'browser_click' }
describe('a reader tab an agent acts in', () => {
  test('wears the agent mark in its colour while calls keep coming', () => {
    const seen = after([acting])
    expect(wornAt(seen, 1000, colour)).toEqual({
      t1: { agent: 'claude', colour: 'colour-of-claude', stopped: false },
    })
  })
  test('lets go once nothing has called on it for a while, and not before', () => {
    const seen = after([acting])
    expect(wornAt(seen, 1000 + ACTIVE_FOR - 1, colour).t1?.stopped).toBe(false)
    expect(wornAt(seen, 1000 + ACTIVE_FOR, colour)).toEqual({})
    expect(nextLapse(seen, 1000)).toBe(1000 + ACTIVE_FOR)
    expect(nextLapse(seen, 1000 + ACTIVE_FOR)).toBeNull()
  })
  test('keeps acting whatever the reader does there: nothing they do takes it', () => {
    const seen = after([acting])
    heard(seen, { ...acting, verb: 'browser_type' }, 1000 + ACTIVE_FOR - 1)
    expect(wornAt(seen, 1000 + ACTIVE_FOR + 10, colour).t1?.stopped).toBe(false)
  })
  test('the stop mutes every tab that was being acted in, and only those', () => {
    const quiet: AgentEvent = { kind: 'acting', agent: 'claude', tab: 'old', verb: 'browser_read' }
    const seen = nothing()
    heard(seen, quiet, 0)
    heard(seen, acting, ACTIVE_FOR + 10)
    heard(seen, { kind: 'stopped', closed: false }, ACTIVE_FOR + 20)
    const worn = wornAt(seen, ACTIVE_FOR * 10, colour)
    expect(worn.t1?.stopped).toBe(true)
    expect(worn.old).toBeUndefined()
    heard(seen, { kind: 'resumed', agent: '' }, ACTIVE_FOR * 10)
    expect(wornAt(seen, ACTIVE_FOR * 10, colour)).toEqual({})
  })
  test('stopping one agent mutes its tabs and leaves another agent acting', () => {
    const seen = after([
      acting,
      { kind: 'acting', agent: 'codex', tab: 't2', verb: 'browser_type' },
      { kind: 'paused', agent: 'claude' },
    ])
    const worn = wornAt(seen, 1010, colour)
    expect(worn.t1?.stopped).toBe(true)
    expect(worn.t2?.stopped).toBe(false)
    heard(seen, { kind: 'resumed', agent: 'claude' }, 1020)
    expect(wornAt(seen, 1020, colour).t1?.stopped).toBe(false)
  })
  test('a tab that closed wears nothing, stop and all', () => {
    const seen = after([acting, { kind: 'paused', agent: 'claude' }, { kind: 'closed', agent: 'claude', id: 't1' }])
    expect(wornAt(seen, 1003, colour)).toEqual({})
  })
  test('the latest agent to call on a tab is the one it wears', () => {
    const seen = after([acting, { kind: 'acting', agent: 'codex', tab: 't1', verb: 'browser_read' }])
    expect(wornAt(seen, 1002, colour).t1?.agent).toBe('codex')
  })
})
describe('an agent own tabs', () => {
  test('are never in the strip: the panel draws them', () => {
    const seen = after([
      { kind: 'tab', agent: 'claude', id: 'a1', url: 'https://shop.example/', title: 'Shop' },
      { kind: 'acting', agent: 'claude', tab: 'a1', verb: 'browser_open' },
    ])
    expect(wornAt(seen, 1002, colour)).toEqual({})
    expect(seen.tabs.a1?.title).toBe('Shop')
  })
  test('go when the second stop closes them', () => {
    const seen = after([
      { kind: 'tab', agent: 'claude', id: 'a1', url: 'https://shop.example/', title: 'Shop' },
      { kind: 'stopped', closed: false },
      { kind: 'stopped', closed: true },
    ])
    expect(seen.tabs).toEqual({})
    expect(seen.stopped).not.toBeNull()
  })
})
describe('a note an agent writes in', () => {
  test('wears the mark on every tab showing it', () => {
    const seen = nothing()
    wrote(seen, 'claude', ['n1', 'n2'], 5000)
    expect(Object.keys(wornAt(seen, 5000, colour))).toEqual(['n1', 'n2'])
    expect(seen.doing.claude?.verb).toBe('edit_note')
  })
})
describe('the overview', () => {
  test('puts back who is stopped, and when, for a window arriving', () => {
    const seen = nothing()
    const overview: Overview = {
      agents: [],
      tabs: [],
      approvals: [],
      questions: [],
      stopped: false,
      halted: ['claude'],
      connected: ['claude'],
    }
    overviewed(seen, overview, 100)
    expect(seen.halted).toEqual({ claude: 100 })
    expect(seen.connected).toEqual(['claude'])
  })
  test('keeps only the questions still waiting', () => {
    const seen = nothing()
    const approval = {
      id: 'q1',
      agent: 'claude',
      name: 'Claude',
      category: 'paying',
      summary: 'Pay',
      asked: 0,
      answer: 'pending',
    } as const
    heard(seen, { kind: 'asked', approval }, 1)
    expect(seen.approvals).toHaveLength(1)
    heard(seen, { kind: 'answered', approval: { ...approval, answer: 'expired' } }, 2)
    expect(seen.approvals).toEqual([])
  })
})
test('what an agent asks the reader is a question with its choices, at the step that asked', () => {
  const asked = { id: 'ask_1', agent: 'claude', thread: 't', step: 's', at: 1, choices: ['Blue', 'Red'] }
  const choice = askOf({ ...asked, kind: 'choice', message: 'Which colour?' })
  expect(choice).toMatchObject({ id: 'ask_1', thread: 't', step: 's' })
  const options = asked.choices.map((label) => ({ label, description: '' }))
  expect(choice.questions).toEqual([{ question: 'Which colour?', header: '', options }])
  const named = askOf({ ...asked, choices: [], kind: 'text', message: 'Which name?', placeholder: 'Ada' })
  expect(named.questions).toEqual([{ question: 'Which name?', header: '', options: [], placeholder: 'Ada' }])
})
