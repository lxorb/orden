import { type AgentHeard, providePort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import {
  answerOf,
  type Call,
  count,
  done,
  flag,
  gatedBy,
  maybe,
  need,
  needScope,
  permitted,
  Refused,
  short,
  untilStopped,
  verbsOf,
  writerOf,
} from '../src/api'

const READER = { agent: null }
function agent(scopes: string[], mode: 'unsupervised' | 'confirm' | 'autonomous' = 'confirm') {
  return {
    agent: {
      id: 'claude',
      builtIn: false,
      name: 'Claude',
      scopes,
      spaces: 'all' as const,
      mode,
      programs: [],
      sites: {},
    },
  }
}
function call(args: Record<string, unknown>, caller: Call['caller'] = READER): Call {
  return { verb: 'read_note', args, caller }
}
describe('what a verb was told', () => {
  test('a word it needs, one it may have, a flag and a count within bounds', () => {
    const told = call({ path: ' Plan.md ', quiet: 'yes', lines: '900', empty: '  ' })
    expect(need(told, 'path')).toBe('Plan.md')
    expect(() => need(told, 'empty')).toThrow(Refused)
    expect(maybe(told, 'missing')).toBeNull()
    expect(flag(told, 'quiet')).toBe(true)
    expect(count(told, 'lines', 10, 500)).toBe(500)
    expect(count(told, 'none', 10, 500)).toBe(10)
    expect(() => short('query', 'x'.repeat(1001))).toThrow(Refused)
  })
  test('the writer is the agent, or orden for the command line', () => {
    expect(writerOf(call({}))).toEqual({ id: 'cli', name: 'orden' })
    expect(writerOf(call({}, agent([])))).toEqual({ id: 'claude', name: 'Claude' })
  })
  test('a scope the agent was not granted is refused; the reader holds every scope', () => {
    expect(() => needScope(call({}, agent(['notes.read'])), 'tree', 'moving')).toThrow(Refused)
    expect(() => needScope(call({}), 'tree', 'moving')).not.toThrow()
  })
  test('an agent under Full permissions holds every scope, whatever its grant kept', () => {
    const full = call({}, agent(['notes.read'], 'autonomous'))
    expect(() => needScope(full, 'tree', 'moving')).not.toThrow()
    expect(() => needScope(full, 'workspace.focus', 'a split')).not.toThrow()
  })
})
describe('answers', () => {
  test('a result, marked untrusted when it says where it came from', () => {
    expect(done(1)).toEqual({ ok: true, status: 'ok', result: 1 })
    expect(done(1, 'a web page')).toMatchObject({ untrusted: 'a web page' })
  })
  test('a refusal keeps its code, and anything else thrown fails', () => {
    expect(answerOf(new Refused('protected', 'no'))).toMatchObject({ code: 'protected' })
    expect(answerOf(new Error('broke'))).toMatchObject({ code: 'failed', message: 'broke' })
  })
  test('the reader and an agent with full permissions are never asked', async () => {
    await expect(permitted(call({}), 'writing', 'Write Plan.md')).resolves.toBeUndefined()
    await expect(permitted(call({}, agent([], 'autonomous')), 'writing', 'Write Plan.md')).resolves.toBeUndefined()
  })
})
describe('a table of verbs', () => {
  test('answers what a verb throws, and a gate turned off refuses before the verb runs', async () => {
    let ran = 0
    const verbs = verbsOf({
      list_spaces: (told) => done(told.verb),
      read_note: () => {
        throw new Refused('no_such_file', 'gone')
      },
      query_base: gatedBy(
        () => false,
        'databases are',
        () => {
          ran += 1
          return done(null)
        },
      ),
    })
    expect(await verbs.list_spaces('list_spaces', {}, READER)).toEqual(done('list_spaces'))
    expect(await verbs.read_note('read_note', {}, READER)).toMatchObject({ code: 'no_such_file' })
    expect(await verbs.query_base('query_base', {}, READER)).toMatchObject({ code: 'not_granted' })
    expect(ran).toBe(0)
  })
})
describe('a call the reader can stop', () => {
  test('does not begin while the stop cannot be heard', async () => {
    const run = vi.fn(() => Promise.resolve(null))
    await expect(untilStopped(call({}, agent([])), run)).rejects.toThrow('the agents are not running')
    expect(run).not.toHaveBeenCalled()
  })
})
describe('a chat ending its thread', () => {
  test('ends the calls of that thread, never those of another thread or of no thread', async () => {
    const hearers: ((heard: AgentHeard) => void)[] = []
    const unprovide = providePort('agents.reader', {
      knows: () => Promise.resolve(false),
      waiting: () => Promise.resolve(0),
      ask: () => Promise.resolve(''),
      answer: () => undefined,
      heard: () => Promise.resolve(null),
      asked: () => Promise.resolve(() => undefined),
      gone: () => Promise.resolve(),
      hear: (on) => {
        hearers.push(on)
        return Promise.resolve(() => undefined)
      },
    })
    const calls: Call[] = [
      { verb: 'run_terminal', args: {}, caller: { ...agent([]), thread: 'thread-t' } },
      { verb: 'run_terminal', args: {}, caller: { ...agent([]), thread: 'thread-u' } },
      { verb: 'run_terminal', args: {}, caller: agent([]) },
    ]
    const signals: AbortSignal[] = []
    let end: () => void = () => undefined
    const over = new Promise<null>((done) => {
      end = () => done(null)
    })
    const running = calls.map((one, at) =>
      untilStopped(one, (stopped) => {
        signals[at] = stopped
        return over
      }),
    )
    const aborted = () => signals.map((one) => one.aborted)
    await vi.waitFor(() => expect(aborted()).toEqual([false, false, false]))
    for (const hear of hearers) hear({ kind: 'ended', agent: 'claude', thread: 'thread-t' })
    expect(aborted()).toEqual([true, false, false])
    end()
    await Promise.all(running)
    for (const hear of hearers) hear({ kind: 'stopped' })
    expect(aborted()).toEqual([true, false, false])
    unprovide()
  })
})
