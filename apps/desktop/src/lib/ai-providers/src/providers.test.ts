import { describe, expect, test } from 'vitest'
import { apiRoot, bodyFor, conversationUrl, deltaIn, firstModel, headersFor, type Message } from './providers'
import { modelsIn, modelsUrl, type Provider, reachable, transcribes, troubleIn, usable } from './providers'

const of = (kind: Provider['kind'], model = 'm'): Provider => ({ id: kind, kind, name: '', model })
const server = (baseUrl: string): Provider => ({ ...of('compatible'), baseUrl })
const HERE = 'http://localhost:11434'
test.each([
  ['http://localhost:11434', 'http://localhost:11434/v1'],
  ['http://localhost:11434/v1//', 'http://localhost:11434/v1'],
  ['https://gateway.example/v2', 'https://gateway.example/v2'],
  ['http://127.0.0.1:11434/v1', 'http://localhost:11434/v1'],
  ['HTTP://[::1]:1234', 'http://localhost:1234/v1'],
  ['http://127.0.0.100:80', 'http://127.0.0.100:80/v1'],
  ['https://127.0.0.1:8443', 'https://127.0.0.1:8443/v1'],
  ['   ', ''],
])('a server typed as "%s" is asked at "%s"', (typed, root) => {
  expect(apiRoot(server(typed))).toBe(root)
})
test('what can be asked needs an address, a model and, unless it is the reader’s own server, a key', () => {
  expect([usable(of('anthropic')), usable(of('anthropic', '')), usable(server(HERE)), usable(server(''))]).toEqual([
    true,
    false,
    true,
    false,
  ])
  for (const kind of ['anthropic', 'openai', 'gemini', 'chatgpt'] as const) {
    expect([reachable(of(kind), false), reachable(of(kind), true)], kind).toEqual([false, true])
  }
  expect([reachable(server(HERE), false), reachable(server(''), true)]).toEqual([true, false])
  expect([usable(of('codex', '')), reachable(of('codex', ''), false)]).toEqual([true, true])
  const hears = (['openai', 'chatgpt', 'codex', 'gemini', 'anthropic'] as const).filter((kind) => transcribes(of(kind)))
  expect(hears).toEqual(['openai'])
})
describe('a question', () => {
  const messages: Message[] = [
    { role: 'system', content: 'Be brief.' },
    { role: 'system', content: 'The note says herons.' },
    { role: 'user', content: 'Why?' },
    { role: 'assistant', content: 'Fish.' },
  ]
  const system = 'Be brief.\n\nThe note says herons.'
  const said = messages.slice(2)
  const responses = { model: 'm', instructions: system, input: said, store: false, stream: true }
  const type = { 'content-type': 'application/json' }
  test.each([
    [
      of('anthropic'),
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': 'k', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      { model: 'm', max_tokens: 32_000, stream: true, system, messages: said },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Herons' } },
    ],
    [
      of('openai'),
      'https://api.openai.com/v1/responses',
      { authorization: 'Bearer k' },
      responses,
      { type: 'response.output_text.delta', delta: 'Herons' },
    ],
    [
      of('chatgpt'),
      'https://api.openai.com/v1/responses',
      { authorization: 'Bearer k' },
      responses,
      { type: 'response.output_text.delta', delta: 'Herons' },
    ],
    [
      server(HERE),
      'http://localhost:11434/v1/chat/completions',
      { authorization: 'Bearer k' },
      { model: 'm', stream: true, stream_options: { include_usage: true }, messages },
      { choices: [{ delta: { content: 'Herons' } }] },
    ],
    [
      of('gemini'),
      'https://generativelanguage.googleapis.com/v1beta/models/m:streamGenerateContent?alt=sse',
      { 'x-goog-api-key': 'k' },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [
          { role: 'user', parts: [{ text: 'Why?' }] },
          { role: 'model', parts: [{ text: 'Fish.' }] },
        ],
      },
      { candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: 'Herons' }] } }] },
    ],
  ])('to $kind goes to its address, in its words, and its answer is read', (provider, url, key, body, event) => {
    expect(conversationUrl(provider)).toBe(url)
    expect(headersFor(provider, 'k')).toEqual({ ...type, ...key })
    expect(JSON.parse(bodyFor(provider, messages))).toEqual(body)
    expect(JSON.parse(bodyFor(provider, said))).not.toHaveProperty('system')
    expect(deltaIn(provider.kind, event)).toBe('Herons')
    for (const other of [{}, null, 'ping', { type: 'message_start' }, { choices: [] }, { candidates: [] }]) {
      expect(deltaIn(provider.kind, other), JSON.stringify(other)).toBe('')
    }
  })
  test('cut in the middle of a character is still text a server can read', () => {
    const cut: Message = { role: 'user', content: '🦩 herons 🦩'.slice(0, -1) }
    expect(bodyFor(of('openai'), [cut])).toContain('"🦩 herons \ufffd"')
  })
  test('to a server that wants no key carries none', () => {
    expect(headersFor(server(HERE), '')).toEqual(type)
  })
})
test('what went wrong is read out of every shape it is said in', () => {
  expect(troubleIn({ error: { message: 'no such model' } })).toBe('no such model')
  expect(troubleIn({ error: 'invalid_api_key' })).toBe('invalid_api_key')
  expect(troubleIn([{ error: { code: 429, message: 'Quota exceeded.' } }])).toBe('Quota exceeded.')
  expect(troubleIn({ type: 'response.failed', response: { error: { message: 'no' } } })).toBe('no')
  expect(troubleIn({ type: 'error', message: 'rate limited' })).toBe('rate limited')
  for (const fine of [{ choices: [] }, null, { error: {} }, { error: { message: '' } }]) {
    expect(troubleIn(fine), JSON.stringify(fine)).toBeNull()
  }
})
test('the models listed are those meant to be, by the names they are asked by, sorted and once', () => {
  expect(modelsUrl(of('openai'))).toBe('https://api.openai.com/v1/models')
  expect(modelsUrl(of('gemini'))).toMatch(/\/models\?pageSize=1000$/)
  expect(modelsIn({ data: [{ id: 'b' }, { id: 'a' }, { id: 'b' }, { id: 5 }, {}] })).toEqual(['a', 'b'])
  const plan = [
    { slug: 'gpt-b', visibility: 'list' },
    { slug: 'gpt-hidden', visibility: 'hide' },
  ]
  expect(modelsIn({ models: plan })).toEqual(['gpt-b'])
  const google = [
    { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] },
  ]
  expect(modelsIn({ models: google })).toEqual(['gemini-3-flash'])
  for (const body of [null, {}, { data: 'nope' }]) expect(modelsIn(body)).toEqual([])
})
test.each([
  ['openai', 'gpt-4.1 gpt-5-pro gpt-5.4 gpt-5.5-mini gpt-5.5 gpt-5.5-2026-04-23 gpt-5-search-api tts-1', 'gpt-5.5'],
  ['openai', 'babbage-002 gpt-5.4-mini gpt-4.1', 'gpt-5.4-mini'],
  ['openai', 'babbage-002 davinci-002 tts-1', null],
  ['anthropic', 'claude-haiku-4-5 claude-opus-5-5 claude-sonnet-4-5-20250929 claude-sonnet-5', 'claude-sonnet-5'],
  ['anthropic', 'claude-sonnet-5-20260101 claude-sonnet-5', 'claude-sonnet-5'],
  ['gemini', 'gemini-3.1-pro-preview gemini-3.8-flash gemini-3.8-live gemini-4-argon', 'gemini-4-argon'],
  ['gemini', 'gemini-2.5-flash gemini-3.8-flash gemini-3.8-flash-tts gemini-embedding-2', 'gemini-3.8-flash'],
  ['gemini', 'gemini-3-flash gemini-3-pro-preview gemini-3-nova gemini-3-pro', 'gemini-3-pro'],
  ['gemini', 'gemini-3-flash gemini-3-nova', 'gemini-3-nova'],
  ['gemini', 'gemini-embedding-2 imagen-4.0-generate', null],
  ['compatible', 'llama3 babbage-like', 'llama3'],
] as const)('%s starts, of %s, on %s', (kind, ids, first) => {
  expect(firstModel(kind, ids.split(' '))).toBe(first)
})
