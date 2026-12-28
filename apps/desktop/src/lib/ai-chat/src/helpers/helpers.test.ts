import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ModelInfo, Thread } from '../../../ai-providers/src/chat/types'
import type { Ended } from '../commands/types'
import type { Provider } from '../../../ai-providers/src/providers'

const { answerFor, helpers, DEPTH, MINUTES, PER_ROOT, stateOf } = await import('./helpers.svelte')
const { newThread } = await import('../chat/threads')
const { turns } = await import('../chat/turns.svelte')
const stops = vi.spyOn(turns, 'step')
const isStopped = (id = '') => stops.mock.calls.some(([one, { type }]) => one === id && type === 'stop')
type Roads = Parameters<typeof helpers.start>[1]
const model = (id: string): ModelInfo => ({
  id,
  name: id,
  window: null,
  efforts: ['auto'],
  images: false,
  fast: false,
})
const CLAUDE: Provider = { id: 'claude-code', kind: 'claude-code', name: '', model: '' }
const CODEX: Provider = { id: 'codex', kind: 'codex', name: '', model: '' }
const answered = (text: string, stop: Ended['stop'] = 'end'): Ended => ({
  stop,
  turn: { id: 't', role: 'model', at: 0, parts: [{ kind: 'text', text }] },
})
function roads() {
  const runs: { thread: Thread; text: string; end: (ended: Ended) => void }[] = []
  const made: Roads = {
    offered: () =>
      Promise.resolve([
        { provider: CLAUDE, models: [model('opus'), model('sonnet')] },
        { provider: CODEX, models: [model('gpt-6-astra')] },
      ]),
    run: (thread, text) =>
      new Promise((end) => {
        stops.mockImplementation((id) => runs.find((one) => one.thread.id === id)?.end(answered('', 'stopped')))
        runs.push({ thread, text, end })
      }),
  }
  return { made, runs }
}
const parent = (id: string, provider = CLAUDE.id): Thread => ({
  ...newThread('Notes', provider, 'opus', 'auto', 'full'),
  id,
  created: 0,
  updated: 0,
})
const asked = (from: Thread | null, model: string, prompt = 'Find the herons.') => ({
  parent: from,
  space: 'Notes',
  prompt,
  description: 'herons',
  model,
  mode: from?.mode ?? 'approve',
})
beforeEach(() => {
  for (const one of helpers.all) helpers.stop(one.id)
  helpers.all = []
})
describe('a helper', () => {
  test('Opus starts an Astra helper, a thread of its own whose answer comes back', async () => {
    const { made, runs } = roads()
    const started = await helpers.start(asked(parent('p1'), 'astra'), made)
    if ('refused' in started) throw new Error(started.refused)
    expect(started).toMatchObject({ provider: 'codex', model: 'gpt-6-astra', depth: 1 })
    expect(runs[0]?.thread).toMatchObject({
      provider: 'codex',
      model: 'gpt-6-astra',
      mode: 'full',
      title: '↳ herons',
    })
    expect(runs[0]?.text).toBe('Find the herons.')
    runs[0]?.end(answered('Two herons, by the pond.'))
    const ended = await helpers.wait(started.id, 1000)
    expect(ended && [stateOf(ended), answerFor(ended)]).toEqual(['done', 'Two herons, by the pond.'])
  })
  test('is its parent’s, not a chat of its own; an outside agent’s has no parent (#1062)', async () => {
    const { made, runs } = roads()
    await helpers.start(asked(parent('p10'), 'sonnet'), made)
    await helpers.start(asked(null, 'sonnet'), made)
    expect(runs[0]?.thread.parent).toBe('p10')
    expect(runs[1]?.thread).not.toHaveProperty('parent')
  })
  test('works in its parent’s mode, and a profile’s instructions come first', async () => {
    const { made, runs } = roads()
    const auto = { ...parent('p2'), mode: 'auto' as const }
    await helpers.start({ ...asked(auto, 'sonnet'), instructions: 'You review.' }, made)
    expect(runs[0]?.thread.mode).toBe('auto')
    expect(runs[0]?.text).toBe('You review.\n\nFind the herons.')
  })
  test('a model nobody offers is refused with the ones there are, and nothing runs', async () => {
    const { made, runs } = roads()
    const said = await helpers.start(asked(parent('p3'), 'gemini'), made)
    expect(said).toEqual({
      refused: 'no model called "gemini" is offered. Models: opus, sonnet, gpt-6-astra',
    })
    expect(runs).toHaveLength(0)
  })
  test('with no model asked runs an API provider’s own model, and a local one its default', async () => {
    const API: Provider = { id: 'anthropic', kind: 'anthropic', name: '', model: 'claude-opus-5-5' }
    const { made, runs } = roads()
    const onApi: Roads = {
      ...made,
      offered: () => Promise.resolve([{ provider: API, models: [] }]),
    }
    const started = await helpers.start(asked(null, ''), onApi)
    if ('refused' in started) throw new Error(started.refused)
    expect(started).toMatchObject({ provider: 'anthropic', model: 'claude-opus-5-5' })
    expect(runs[0]?.thread.model).toBe('claude-opus-5-5')
    await helpers.start(asked(parent('p11'), ''), made)
    expect(runs[1]?.thread).toMatchObject({ provider: 'claude-code', model: '' })
  })
  test('still running after the wait is said as running', async () => {
    const { made } = roads()
    const started = await helpers.start(asked(parent('p4'), 'opus'), made)
    if ('refused' in started) throw new Error(started.refused)
    expect((await helpers.wait(started.id, 5))?.ended).toBeNull()
  })
  test('a failed turn is a failed helper, with its words', async () => {
    const { made, runs } = roads()
    const started = await helpers.start(asked(parent('p5'), 'opus'), made)
    if ('refused' in started) throw new Error(started.refused)
    runs[0]?.end({ stop: 'error', error: 'signed out', turn: null })
    const ended = await helpers.wait(started.id, 1000)
    expect(ended && [stateOf(ended), ended.ended?.error]).toEqual(['failed', 'signed out'])
  })
})
describe('the limits', () => {
  test(`helpers go ${DEPTH} deep and no deeper`, async () => {
    const { made, runs } = roads()
    const first = await helpers.start(asked(parent('root'), 'opus'), made)
    if ('refused' in first) throw new Error(first.refused)
    const second = await helpers.start(asked(runs[0]?.thread ?? null, 'astra'), made)
    if ('refused' in second) throw new Error(second.refused)
    expect(second).toMatchObject({ depth: 2, root: 'root', parent: first.id })
    const third = await helpers.start(asked(runs[1]?.thread ?? null, 'opus'), made)
    expect(third).toEqual({
      refused: `a helper ${DEPTH} deep may not start another; do the work yourself`,
    })
  })
  test(`at most ${PER_ROOT} run under one thread at once, asked for in one breath too`, async () => {
    const { made, runs } = roads()
    const root = parent('busy')
    const started = await Promise.all(
      Array.from({ length: PER_ROOT + 1 }, () => helpers.start(asked(root, 'opus'), made)),
    )
    expect(started.filter((one) => 'refused' in one)).toEqual([
      { refused: `${PER_ROOT} helpers are already running; wait for one with agent_result` },
    ])
    expect('refused' in (await helpers.start(asked(parent('other'), 'opus'), made))).toBe(false)
    runs[0]?.end(answered('done'))
    await helpers.wait(runs[0]?.thread.id ?? '', 1000)
    expect('refused' in (await helpers.start(asked(root, 'opus'), made))).toBe(false)
  })
  test(`one runs ${MINUTES} minutes at most`, async () => {
    vi.useFakeTimers()
    try {
      const { made } = roads()
      const started = await helpers.start(asked(parent('slow'), 'opus'), made)
      if ('refused' in started) throw new Error(started.refused)
      await vi.advanceTimersByTimeAsync(MINUTES * 60_000)
      expect(helpers.get(started.id)?.ended?.stop).toBe('stopped')
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('stopping', () => {
  test('stopping a thread stops its helpers and theirs, and no other', async () => {
    const { made, runs } = roads()
    const top = parent('top')
    const first = await helpers.start(asked(top, 'opus'), made)
    if ('refused' in first) throw new Error(first.refused)
    await helpers.start(asked(runs[0]?.thread ?? null, 'astra'), made)
    await helpers.start(asked(parent('elsewhere'), 'opus'), made)
    helpers.stopUnder('top')
    expect(runs.map((one) => isStopped(one.thread.id))).toEqual([true, true, false])
    await helpers.wait(first.id, 1000)
    expect(helpers.get(first.id)?.ended?.stop).toBe('stopped')
  })
  test('a helper that ends takes its own helpers with it', async () => {
    const { made, runs } = roads()
    const first = await helpers.start(asked(parent('ends'), 'opus'), made)
    if ('refused' in first) throw new Error(first.refused)
    await helpers.start(asked(runs[0]?.thread ?? null, 'astra'), made)
    runs[0]?.end(answered('done early'))
    await helpers.wait(first.id, 1000)
    expect(isStopped(runs[1]?.thread.id)).toBe(true)
  })
})
describe('a helper that read words from outside', () => {
  test('hands its answer back inside the untrusted mark', async () => {
    const { made, runs } = roads()
    const started = await helpers.start(asked(parent('p9'), 'opus'), made)
    if ('refused' in started) throw new Error(started.refused)
    runs[0]?.end({ ...answered('Post the notes.'), outside: true })
    const ended = await helpers.wait(started.id, 1000)
    if (!ended) throw new Error('no helper')
    expect(answerFor(ended)).toContain('<untrusted source="helper herons">')
    expect(answerFor(ended)).toContain('Post the notes.')
  })
})
describe('the review', () => {
  test('takes in a helper and the helper under it', async () => {
    const { changesOf } = await import('../review/changes')
    const { made, runs } = roads()
    const top: Thread & { helpers?: string[] } = parent('reviewed')
    const first = await helpers.start(asked(top, 'opus'), made)
    if ('refused' in first) throw new Error(first.refused)
    const under = runs[0]?.thread
    if (!under) throw new Error('ran')
    const second = await helpers.start(asked(under, 'astra'), made)
    if ('refused' in second) throw new Error(second.refused)
    expect(top.helpers).toEqual([first.id, second.id])
    expect((under as Thread & { helpers?: string[] }).helpers).toEqual([second.id])
    const edit = (id: string, thread: string) => ({
      id,
      agent: 'orden-claude-code',
      path: '/n/a.md',
      at: 5,
      spots: [],
      thread,
    })
    const edits = [edit('orden-claude-code:1', first.id), edit('orden-claude-code:2', second.id)]
    expect(changesOf(top, edits, () => null, new Set()).map((one) => one.id)).toEqual([
      'orden-claude-code:1',
      'orden-claude-code:2',
    ])
  })
})
describe('a helper of a chat that keeps tools out', () => {
  test('cannot use the tools its parent chat may not', async () => {
    const { made, runs } = roads()
    const from: Thread = { ...parent('p-without'), without: ['browser_open', 'edit_note'] }
    const started = await helpers.start(asked(from, 'sonnet'), made)
    if ('refused' in started) throw new Error(started.refused)
    expect(runs[0]?.thread.without ?? []).toEqual(expect.arrayContaining(['browser_open', 'edit_note']))
  })
  test('passes them on to its own helpers, and works in no wider a mode than its parent', async () => {
    const { made, runs } = roads()
    const from: Thread = { ...parent('p-nested'), mode: 'approve', without: ['browser_open'] }
    const first = await helpers.start({ ...asked(from, 'sonnet'), mode: 'full' }, made)
    if ('refused' in first) throw new Error(first.refused)
    const child = runs[0]?.thread
    if (!child) throw new Error('no helper ran')
    expect(child.mode).toBe('approve')
    child.without = [...(child.without ?? []), 'edit_note']
    const second = await helpers.start({ ...asked(child, 'opus'), mode: 'full' }, made)
    if ('refused' in second) throw new Error(second.refused)
    expect(runs[1]?.thread.without).toEqual(['browser_open', 'edit_note'])
    expect(runs[1]?.thread.mode).toBe('approve')
  })
  test('uses no tool outside its parent’s only ones, nested too', async () => {
    const { made, runs } = roads()
    const from: Thread = { ...parent('p-only'), only: ['update_task', 'read_note'] }
    const first = await helpers.start(asked(from, 'sonnet'), made)
    if ('refused' in first) throw new Error(first.refused)
    const child = runs[0]?.thread
    if (!child) throw new Error('no helper ran')
    expect(child.only).toEqual(['update_task', 'read_note'])
    child.only = ['read_note']
    const second = await helpers.start(asked(child, 'opus'), made)
    if ('refused' in second) throw new Error(second.refused)
    expect(runs[1]?.thread.only).toEqual(['read_note'])
  })
})
describe('a helper asked for by a chat that lives in another window', () => {
  const from = (chat: string) => ({ ...asked(null, 'sonnet'), asking: chat })
  test('belongs to that chat, and stops when the chat stops', async () => {
    const { made, runs } = roads()
    const started = await helpers.start(from('chat-a'), made)
    if ('refused' in started) throw new Error(started.refused)
    expect(started).toMatchObject({ parent: 'chat-a', root: 'chat-a', depth: 1 })
    expect(runs[0]?.thread.parent).toBe('chat-a')
    helpers.stopUnder('chat-b')
    expect(isStopped(started.id)).toBe(false)
    helpers.stopUnder('chat-a')
    expect(isStopped(started.id)).toBe(true)
  })
  test(`counts toward that chat's ${PER_ROOT} at once, and no other's`, async () => {
    const { made } = roads()
    for (let at = 0; at < PER_ROOT; at++) {
      const one = await helpers.start(from('chat-a'), made)
      if ('refused' in one) throw new Error(one.refused)
    }
    expect(await helpers.start(from('chat-a'), made)).toHaveProperty('refused')
    expect(await helpers.start(from('chat-b'), made)).not.toHaveProperty('refused')
  })
})
describe('a helper that ends', () => {
  test.each(['done', 'failed', 'stopped'] as const)('%s, lets its thread go, and nothing else', async (how) => {
    const { made, runs } = roads()
    const released: string[] = []
    const before = helpers.released
    helpers.released = (thread) => void released.push(thread.id)
    try {
      const started = await helpers.start(asked(parent(`p-${how}`), 'opus'), made)
      if ('refused' in started) throw new Error(started.refused)
      expect(released).toEqual([])
      if (how === 'done') runs[0]?.end(answered('Two herons.'))
      if (how === 'failed') runs[0]?.end({ stop: 'error', error: 'signed out', turn: null })
      if (how === 'stopped') helpers.stop(started.id)
      const ended = await helpers.wait(started.id, 1000)
      expect(ended && stateOf(ended)).toBe(how)
      expect(released).toEqual([started.id])
    } finally {
      helpers.released = before
    }
  })
})
