import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import type { LocalKind } from '../kinds'
import type { Heard } from './heard'
import { PROGRAMS, standingOf } from './programs'

const reading = (kind: LocalKind) => {
  const read = PROGRAMS[kind].reader()
  return (event: object) => read(JSON.stringify(event))
}
const wordsOf = (heard: readonly Heard[]) => heard.map((one) => one.text ?? '').join('')
const turn = { threadId: 't', turnId: 'u' }
const said = (method: string, params: object) => ({ method, params: { ...turn, ...params } })
const block = (delta: object) => ({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta } })
const wrote = (type: string, content: object[]) => ({ type, message: { content } })
const message = (id: string, text: string) => said('item/completed', { item: { type: 'agentMessage', id, text } })

const HERONS = 'Herons wait.'
test.each<[LocalKind, string, object[]]>([
  [
    'claude-code',
    'pieces, then the whole',
    [
      block({ type: 'text_delta', text: 'Herons ' }),
      block({ type: 'text_delta', text: 'wait.' }),
      wrote('assistant', [{ type: 'text', text: HERONS }]),
      { ...wrote('assistant', [{ type: 'text', text: 'inner' }]), parent_tool_use_id: 'a-helper' },
    ],
  ],
  ['claude-code', 'only the whole', [wrote('assistant', [{ type: 'text', text: HERONS }])]],
  [
    'codex',
    'pieces, then the whole',
    [
      said('item/agentMessage/delta', { itemId: 'a', delta: 'Herons ' }),
      said('item/agentMessage/delta', { itemId: 'a', delta: 'wait.' }),
      message('a', HERONS),
    ],
  ],
  ['codex', 'only the whole', [message('a', HERONS)]],
  [
    'gemini-cli',
    'pieces, then the whole',
    [
      { type: 'message', role: 'user', content: 'What waits?' },
      { type: 'message', role: 'assistant', content: 'Herons ', delta: true },
      { type: 'message', role: 'assistant', content: 'wait.', delta: true },
      { type: 'message', role: 'assistant', content: HERONS },
    ],
  ],
  ['gemini-cli', 'only the whole', [{ type: 'message', role: 'assistant', content: HERONS }]],
])('%s that prints %s is heard once', (kind, _, events) => {
  expect(wordsOf(events.map(reading(kind)))).toBe(HERONS)
  expect(PROGRAMS[kind].reader()('Update available: 2.1.281')).toEqual({})
})
test('a second message of Codex is a new paragraph', () => {
  expect(wordsOf([message('a', 'One.'), message('b', 'Two.')].map(reading('codex')))).toBe('One.\n\nTwo.')
})

const args = { path: 'Herons.md' }
const item = { type: 'mcpToolCall', id: 'c', server: 'orden', tool: 'read_note', arguments: args }
const content = [{ type: 'text', text: 'Herons wade.' }]
test.each<[LocalKind, object, object]>([
  [
    'claude-code',
    wrote('assistant', [{ type: 'tool_use', id: 'c', name: 'mcp__orden__read_note', input: args }]),
    wrote('user', [{ type: 'tool_result', tool_use_id: 'c', content }]),
  ],
  ['codex', said('item/started', { item }), said('item/completed', { item: { ...item, result: { content } } })],
  [
    'gemini-cli',
    { type: 'tool_use', tool_id: 'c', tool_name: 'mcp_orden_read_note', parameters: args },
    { type: 'tool_result', tool_id: 'c', status: 'success', output: 'Herons wade.' },
  ],
])('%s calls the app’s own tools by their bare names, and their answers are heard', (kind, call, answer) => {
  const read = reading(kind)
  expect(read(call).tool).toEqual({ id: 'c', name: 'read_note', args })
  expect(read(answer).tool).toMatchObject({ id: 'c', done: { text: 'Herons wade.', error: false } })
})
test('a tool of another server is no tool of the app, and the app’s is the one the crate names', () => {
  expect(reading('codex')(said('item/started', { item: { ...item, server: 'somebody-else' } }))).toEqual({})
  const crate = new URL('../../../../../src-tauri/crates/ai/src/ai_cli/args.rs', import.meta.url)
  expect(readFileSync(crate, 'utf8')).toContain(`pub const SERVER: &str = "${item.server}";`)
})

const FULL = "You've hit your usage limit. Upgrade to Pro, or try again at 3:05 PM."
const failed = (error: object) => said('turn/completed', { turn: { id: 'u', status: 'failed', error } })
const REACHED = { state: 'reached', until: null, untilWords: null }
test.each<[LocalKind, object, Heard]>([
  ['claude-code', { type: 'system', subtype: 'init', model: 'claude-opus-5-5[1m]' }, { model: 'claude-opus-5-5' }],
  ['claude-code', block({ type: 'thinking_delta', thinking: 'Hmm.' }), { thinking: 'Hmm.' }],
  [
    'claude-code',
    { type: 'result', is_error: true, result: 'Not logged in. Please run /login' },
    { ended: 'error', trouble: 'Not logged in. Please run /login', signedOut: true },
  ],
  [
    'claude-code',
    { type: 'result', is_error: true, result: "You've hit your limit" },
    { ended: 'error', trouble: "You've hit your limit", limit: REACHED } as Heard,
  ],
  [
    'claude-code',
    { type: 'result', subtype: 'error_during_execution', is_error: true },
    { ended: 'error', trouble: 'error_during_execution' },
  ],
  [
    'claude-code',
    { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1790819400 } },
    { limit: { state: 'reached', until: 1790819400_000, untilWords: null } },
  ],
  [
    'claude-code',
    { type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1 } },
    { limit: { state: 'near', until: 1000, untilWords: null } },
  ],
  ['codex', said('item/reasoning/summaryTextDelta', { itemId: 'r', delta: 'Hmm.' }), { thinking: 'Hmm.' }],
  ['claude-code', { type: 'system', subtype: 'status', status: 'compacting' }, { compacting: true }],
  ['claude-code', { type: 'system', subtype: 'status', status: 'requesting' }, {}],
  ['claude-code', { type: 'system', subtype: 'status', status: null }, { compacting: false }],
  ['codex', said('item/started', { item: { type: 'contextCompaction', id: 'x' } }), { compacting: true }],
  ['codex', said('item/completed', { item: { type: 'contextCompaction', id: 'x' } }), { compacted: '' }],
  ['codex', said('turn/completed', { turn: { id: 'u', status: 'completed' } }), { ended: 'end' }],
  ['codex', said('turn/completed', { turn: { id: 'u', status: 'interrupted' } }), { ended: 'stopped' }],
  [
    'codex',
    failed({ message: FULL, codexErrorInfo: 'usageLimitExceeded' }),
    { ended: 'error', trouble: FULL, limit: { state: 'reached', until: null, untilWords: '3:05 PM' } },
  ],
  ['codex', said('error', { error: { message: 'Busy.' }, willRetry: true }), {}],
  [
    'codex',
    said('error', { error: { message: 'Not logged in.' }, willRetry: false }),
    { trouble: 'Not logged in.', signedOut: true },
  ],
  ['gemini-cli', { type: 'error', severity: 'warning', message: 'Loop detected, carrying on' }, {}],
  ['gemini-cli', { type: 'error', severity: 'error', message: 'boom' }, { trouble: 'boom' }],
  [
    'gemini-cli',
    { type: 'result', status: 'error', error: { message: '401 Unauthorized' } },
    { ended: 'error', trouble: '401 Unauthorized', signedOut: true },
  ],
  [
    'gemini-cli',
    { type: 'result', status: 'error', error: { message: 'Quota exceeded' } },
    { ended: 'error', trouble: 'Quota exceeded', limit: REACHED } as Heard,
  ],
])('%s saying %j is heard as it is meant', (kind, event, heard) => {
  expect(reading(kind)(event)).toEqual(heard)
})
test('what Claude Code sums up by itself is heard with its words', () => {
  const claude = reading('claude-code')
  const told =
    'This session is being continued from a previous conversation that ran out of context.\n\n<system-reminder>\n</system-reminder>\nSummary:\nThey spoke.\n\nOf herons.\nContinue the conversation from where it left off without asking the user any further questions. Resume directly.'
  const synthetic = { type: 'user', isSynthetic: true, message: { content: [{ type: 'text', text: told }] } }
  expect(claude(synthetic)).toEqual({})
  expect(claude({ type: 'system', subtype: 'compact_boundary' })).toEqual({})
  expect(claude(synthetic)).toEqual({ compacted: 'They spoke.\n\nOf herons.' })
})
test('what a request took is counted, with the window of the model', () => {
  const claude = reading('claude-code')
  const usage = { input_tokens: 20, cache_read_input_tokens: 500, cache_creation_input_tokens: 10, output_tokens: 1 }
  claude({ type: 'stream_event', event: { type: 'message_start', message: { usage } } })
  claude({ type: 'stream_event', event: { type: 'message_delta', usage: { output_tokens: 42 } } })
  expect(claude({ type: 'result', modelUsage: { opus: { contextWindow: 1_000_000 } } })).toEqual({
    ended: 'end',
    usage: { input: 530, cached: 500, output: 42, window: 1_000_000 },
  })
  const last = { inputTokens: 500, cachedInputTokens: 100, outputTokens: 30, reasoningOutputTokens: 10 }
  const tokenUsage = { last, modelContextWindow: 272_000 }
  expect(reading('codex')(said('thread/tokenUsage/updated', { tokenUsage })).usage).toEqual({
    input: 500,
    cached: 100,
    output: 30,
    reasoning: 10,
    window: 272_000,
  })
  const stats = { input_tokens: 170, output_tokens: 10, cached: 120 }
  expect(reading('gemini-cli')({ type: 'result', status: 'success', stats })).toEqual({
    ended: 'end',
    usage: { input: 170, cached: 120, output: 10 },
    spent: { input: 170, cached: 120, output: 10 },
  })
})
test('every request of a turn is spent once, however often it is told', () => {
  const claude = reading('claude-code')
  const asked = (input_tokens: number) => ({
    message: { usage: { input_tokens, cache_read_input_tokens: 50, output_tokens: 1 } },
  })
  const stream = (event: object) => claude({ type: 'stream_event', event }).spent
  expect([
    stream({ type: 'message_start', ...asked(100) }),
    stream({ type: 'message_delta', usage: { output_tokens: 40 } }),
    stream({ type: 'message_start', ...asked(200) }),
    stream({ type: 'message_delta', usage: { output_tokens: 9 } }),
  ]).toEqual([
    { input: 150, cached: 50, output: 1 },
    { input: 0, cached: 0, output: 39 },
    { input: 250, cached: 50, output: 1 },
    { input: 0, cached: 0, output: 8 },
  ])
})
test('a ChatGPT plan stands where its fuller window does', () => {
  const limit = (used: number) => {
    const primary = { usedPercent: used, resetsAt: 1790819400 }
    const secondary = { usedPercent: 20, resetsAt: 1790900000 }
    return reading('codex')(said('account/rateLimits/updated', { rateLimits: { primary, secondary } })).limit
  }
  expect(limit(10)).toEqual({ state: 'fine', until: 1790900000_000, untilWords: null })
  expect([limit(85)?.state, limit(100)?.state]).toEqual(['near', 'reached'])
})

const run = (out: string, code = 0, err = '') => ({ program: '/bin/one', out, code, err, timedOut: false })
test.each<[LocalKind, unknown, object]>([
  ['claude-code', null, { state: 'missing', program: null }],
  ['claude-code', { out: 'no program' }, { state: 'missing' }],
  ['claude-code', { ...run(''), timedOut: true }, { state: 'unknown', program: '/bin/one' }],
  [
    'claude-code',
    run('{\n"loggedIn": true, "authMethod": "claude.ai", "subscriptionType": "max", "email": "r@example.com"}'),
    { state: 'in', program: '/bin/one', plan: 'Max', account: 'r@example.com' },
  ],
  ['claude-code', run('{"loggedIn": true, "authMethod": "console"}'), { state: 'in', plan: 'API key' }],
  ['claude-code', run('{"loggedIn": false}', 1), { state: 'out' }],
  ['claude-code', run(''), { state: 'unknown' }],
  ['claude-code', run('', 1, 'error: unknown command'), { state: 'out' }],
  ['codex', run('', 0, 'Logged in using ChatGPT'), { state: 'in', plan: 'ChatGPT' }],
  ['codex', run('', 0, 'Logged in using an API key - sk-...'), { state: 'in', plan: 'API key' }],
  ['codex', run('', 1, 'Not logged in'), { state: 'out' }],
  [
    'gemini-cli',
    run('{"signedIn":true,"method":"google","email":"heron@example.com"}'),
    { state: 'in', plan: null, account: 'heron@example.com' },
  ],
  ['gemini-cli', run('{"signedIn":true,"method":"vertex"}'), { state: 'in', plan: 'Vertex AI' }],
  ['gemini-cli', run('{"signedIn":false}'), { state: 'out' }],
  ['gemini-cli', run('0.99.0'), { state: 'unknown' }],
])('%s answering %j stands so', (kind, answer, standing) => {
  expect(standingOf(kind, answer)).toMatchObject(standing)
})
test('the models a program lists are read with what each can do', () => {
  const claude = PROGRAMS['claude-code'].models({
    models: [
      {
        value: 'default',
        resolvedModel: 'claude-opus-5-5[1m]',
        displayName: 'Default',
        supportedEffortLevels: ['max'],
      },
      { displayName: 'no value' },
    ],
  })
  expect(claude).toEqual([
    { id: 'default', name: 'Default', window: 1_000_000, efforts: ['auto', 'max'], images: true, fast: false },
  ])
  const codex = PROGRAMS.codex.models({
    data: [
      {
        model: 'gpt-6.1-sol',
        displayName: 'GPT-6.1-Sol',
        supportedReasoningEfforts: [
          { reasoningEffort: 'none' },
          { reasoningEffort: 'ultra' },
          { reasoningEffort: 'low' },
        ],
        inputModalities: ['text', 'image'],
        serviceTiers: [{ id: 'priority' }],
      },
      { model: 'hidden-one', hidden: true },
    ],
  })
  expect(codex).toEqual([
    { id: 'gpt-6.1-sol', name: 'GPT-6.1-Sol', window: null, efforts: ['auto', 'off', 'low'], images: true, fast: true },
  ])
  expect(PROGRAMS['gemini-cli'].models(null).map((one) => one.id)).toEqual(['auto', 'pro', 'flash', 'flash-lite'])
  for (const kind of ['claude-code', 'codex'] as const) expect(PROGRAMS[kind].models('models')).toEqual([])
})
