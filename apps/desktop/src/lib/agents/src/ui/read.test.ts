import { describe, expect, test } from 'vitest'
import { readEvent } from './read'
import { aboutOf, callsOf, readCall, sessionMarkdown, today, type Call } from './session'
import { wordFor } from './words'

describe('the crate news, read', () => {
  test('takes every kind 13.1 names', () => {
    expect(readEvent({ kind: 'acting', agent: 'a', tab: 't', verb: 'browser_click' })).toEqual({
      kind: 'acting',
      agent: 'a',
      tab: 't',
      verb: 'browser_click',
    })
    expect(readEvent({ kind: 'paused', agent: 'a' })).toEqual({ kind: 'paused', agent: 'a' })
    expect(readEvent({ kind: 'resumed', agent: '' })).toEqual({ kind: 'resumed', agent: '' })
    expect(readEvent({ kind: 'stopped', closed: true })).toEqual({ kind: 'stopped', closed: true })
    expect(readEvent({ kind: 'connected', agents: ['a', 'b'] })).toEqual({
      kind: 'connected',
      agents: ['a', 'b'],
    })
    expect(readEvent({ kind: 'closed', agent: 'a', id: 'a1' })).toEqual({
      kind: 'closed',
      agent: 'a',
      id: 'a1',
    })
  })
  test('drops what it does not know rather than half applying it', () => {
    expect(readEvent(null)).toBeNull()
    expect(readEvent({ kind: 'acting', agent: 'a' })).toBeNull()
    expect(readEvent({ kind: 'paused', by: 'stop' })).toBeNull()
    expect(readEvent({ kind: 'connected', agents: ['a', 3] })).toBeNull()
    expect(readEvent({ kind: 'asked', approval: { id: 'q1' } })).toBeNull()
    expect(readEvent({ kind: 'something new' })).toBeNull()
    expect(readEvent({ kind: 'ended' })).toBeNull()
  })
  test('hears a chat stop end its thread', () => {
    expect(readEvent({ kind: 'ended', thread: 'thread-a' })).toEqual({ kind: 'ended', thread: 'thread-a' })
  })
  test('keeps the thread a question was raised in', () => {
    const approval = {
      id: 'q1',
      agent: 'orden-cc',
      name: 'Claude Code',
      category: 'writing',
      summary: 'Edit a.md',
      verb: 'edit_note',
      thread: 'thread-a',
      asked: 1,
      answer: 'pending',
    }
    expect(readEvent({ kind: 'asked', approval })).toEqual({ kind: 'asked', approval })
  })
})
describe('the session', () => {
  const lines = [
    {
      at: 1,
      agent: 'a',
      verb: 'browser_open',
      tab: 'a1',
      args: { url: 'https://shop.example/x' },
      status: 'ok',
      ms: 90,
    },
    { at: 2, agent: 'a', verb: 'agent_status', args: {}, status: 'ok', ms: 1 },
    { at: 3, agent: 'b', verb: 'read_note', args: { path: 'Plan.md' }, status: 'ok', ms: 3 },
    { at: 4, agent: 'a', verb: 'edit_note', args: { path: 'Ideas/Plan.md' }, status: 'ok', ms: 4 },
    {
      at: 5,
      agent: 'a',
      verb: 'browser_click',
      tab: 'a1',
      args: { ref: 'e4' },
      status: 'error',
      ms: 20,
    },
    'not a line',
  ]
  test('is one agent calls, newest first, without the bookkeeping', () => {
    const calls = callsOf(lines, 'a')
    expect(calls.map((one) => one.verb)).toEqual(['browser_click', 'edit_note', 'browser_open'])
    expect(calls[2]?.url).toBe('https://shop.example/x')
    expect(calls[0]?.status).toBe('error')
  })
  test('only keeps an address that is a web page', () => {
    expect(
      readCall({
        at: 1,
        agent: 'a',
        verb: 'browser_open',
        args: { url: 'file:///c:/x' },
        status: 'ok',
      })?.url,
    ).toBeNull()
  })
  test('is written into a note as a list with a link to each page and note', async () => {
    const text = await sessionMarkdown('Claude Code', callsOf(lines, 'a'))
    expect(text.startsWith('## Claude Code, ')).toBe(true)
    expect(text).toContain('[shop.example](https://shop.example/x)')
    expect(text).toContain('[[Ideas/Plan]]')
    expect(
      text
        .trim()
        .split('\n')
        .filter((line) => line.startsWith('- ')),
    ).toHaveLength(3)
    expect(text).toContain(' ✗')
  })
  test('names a site in punycode as itself in the note, the first time one is kept', async () => {
    const call = { at: 1, agent: 'a', verb: 'browser_open', args: { url: 'https://xn--mnchen-3ya.de/' }, status: 'ok' }
    expect(await sessionMarkdown('Claude Code', callsOf([call], 'a'))).toContain(
      '[münchen.de](https://xn--mnchen-3ya.de/)',
    )
  })
  test('is filed under the day in UTC, which is what the crate names its files by', () => {
    expect(today(Date.UTC(2026, 8, 30, 23, 30))).toBe('2026-09-30')
  })
  test('has a word for every verb somebody would want to read about', () => {
    expect(wordFor('browser_click')).toBe('Pressing')
    expect(wordFor('edit_note')).toBe('Writing')
    expect(wordFor('agent_pair')).toBeNull()
  })
})
describe('what a call is about', () => {
  test('names a file as the app shows it, never with an ending of its own kinds', () => {
    const call = (path: string): Call => ({
      seq: 1,
      at: 1,
      agent: 'a',
      verb: 'read_note',
      tab: null,
      url: null,
      path,
      status: 'ok',
    })
    const about = (path: string) => aboutOf(call(path), () => null)
    const cases: [string, string][] = [
      ['Work/Plan.md', 'Plan'],
      ['Work/Board.canvas', 'Board'],
      ['Work/Shell.term', 'Shell'],
      ['Work/Talk.chat', 'Talk'],
      ['Work/Site.url', 'Site'],
      ['Work/Site.webloc', 'Site'],
      ['Work/Book.pages', 'Book'],
      ['Work/Tasks.base', 'Tasks'],
      ['Work/report.pdf', 'report.pdf'],
    ]
    for (const [path, shown] of cases) {
      expect(about(path), path).toBe(shown)
    }
  })
})
