import { beforeEach, expect, test, vi } from 'vitest'

let key = ''
vi.mock('./keys', () => ({
  readKey: () => Promise.resolve(key),
}))
const sent: string[] = []
let answer = ''
vi.stubGlobal('fetch', (url: string) => {
  sent.push(url)
  return Promise.resolve(new Response(answer))
})
const { complete, listModels } = await import('./complete')
const HOSTED = { id: 'openai', name: 'OpenAI', kind: 'openai' as const, model: 'gpt-5' }
const OWN = {
  id: 'compatible-1',
  name: 'On this machine',
  kind: 'compatible' as const,
  model: 'llama',
  baseUrl: 'http://localhost:11434',
}
const messages = [{ role: 'user' as const, content: 'the whole note' }]
const line = (event: object) => `data: ${JSON.stringify(event)}`
beforeEach(() => {
  sent.length = 0
  key = ''
})
test('a provider with no key on this device is asked nothing, neither a question nor its models', async () => {
  await expect(complete({ provider: HOSTED, model: HOSTED.model, messages })).rejects.toThrow(/not set up/)
  await expect(listModels(HOSTED)).rejects.toThrow(/not set up/)
  expect(sent).toEqual([])
  key = 'sk-test'
  answer = `${line({ type: 'response.output_text.delta', delta: 'said' })}\n${line({ type: 'response.completed' })}`
  expect(await complete({ provider: HOSTED, model: HOSTED.model, messages })).toBe('said')
  expect(sent).toEqual(['https://api.openai.com/v1/responses'])
})
test('a model on this machine wants no key, and its last line is kept though no line break follows it', async () => {
  const piece = (content: string, finish_reason?: string) => line({ choices: [{ delta: { content }, finish_reason }] })
  answer = `${piece('one ')}\n${piece('two', 'stop')}`
  const pieces: string[] = []
  const stream = (one: string) => pieces.push(one)
  expect(await complete({ provider: OWN, model: OWN.model, messages, stream })).toBe('one two')
  expect(pieces).toEqual(['one ', 'two'])
  expect(sent).toEqual(['http://localhost:11434/v1/chat/completions'])
})
const CLOSED = 'The connection closed before the answer was finished.'
const stops = (delta: object) => line({ type: 'message_delta', delta })
const over = (reason: string) => line({ type: 'response.incomplete', response: { incomplete_details: { reason } } })
const chose = (finish_reason: string | null) => line({ choices: [{ delta: {}, finish_reason }] })
const drew = (finishReason: string) => line({ candidates: [{ finishReason }] })
test.each([
  ['anthropic', stops({}), CLOSED],
  ['anthropic', stops({ stop_reason: 'end_turn' }), null],
  ['anthropic', stops({ stop_reason: 'max_tokens' }), 'Length limit'],
  ['anthropic', stops({ stop_reason: 'refusal' }), 'Declined'],
  ['openai', line({ type: 'response.in_progress' }), CLOSED],
  ['openai', over('max_output_tokens'), 'Length limit'],
  ['openai', over('content_filter'), 'Declined'],
  ['compatible', chose(null), CLOSED],
  ['compatible', 'data: [DONE]', null],
  ['compatible', `${chose('length')}\ndata: [DONE]`, 'Length limit'],
  ['gemini', line({ candidates: [{}] }), CLOSED],
  ['gemini', drew('STOP'), null],
  ['gemini', drew('MAX_TOKENS'), 'Length limit'],
  ['gemini', line({ promptFeedback: { blockReason: 'OTHER' } }), 'Declined'],
] as const)('an answer of %s ending in %s counts as whole only when it is', async (kind, last, trouble) => {
  key = 'sk-test'
  answer = last
  const asking = complete({ provider: { ...OWN, kind }, model: 'm', messages })
  await (trouble === null ? expect(asking).resolves.toBe('') : expect(asking).rejects.toThrow(trouble))
})
test.each([
  [
    'anthropic',
    [
      { type: 'message_start', message: { usage: { input_tokens: 700, output_tokens: 1 } } },
      { type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 9 } },
    ],
  ],
  ['openai', [{ type: 'response.incomplete', response: { usage: { input_tokens: 700, output_tokens: 9 } } }]],
  [
    'compatible',
    [{ choices: [{ finish_reason: 'length' }] }, { choices: [], usage: { prompt_tokens: 700, completion_tokens: 9 } }],
  ],
  [
    'gemini',
    [{ candidates: [{ finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 700, candidatesTokenCount: 9 } }],
  ],
] as const)('says what an answer of %s cost, whole or cut', async (kind, events) => {
  key = 'sk-test'
  answer = events.map(line).join('\n')
  const spent = vi.fn()
  await complete({ provider: { ...OWN, kind }, model: 'm', messages, spent }).catch(() => undefined)
  expect(spent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input: 700, output: 9 }))
})
