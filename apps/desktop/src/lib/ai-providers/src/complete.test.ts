import { beforeEach, expect, test, vi } from 'vitest'

let key = ''
vi.mock('./keys', async (original) => ({
  ...(await original<object>()),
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
  answer = line({ type: 'response.output_text.delta', delta: 'said' })
  expect(await complete({ provider: HOSTED, model: HOSTED.model, messages })).toBe('said')
  expect(sent).toEqual(['https://api.openai.com/v1/responses'])
})
test('a model on this machine wants no key, and its last line is kept though no line break follows it', async () => {
  const piece = (content: string) => line({ choices: [{ delta: { content } }] })
  answer = `${piece('one ')}\n${piece('two')}`
  const pieces: string[] = []
  const stream = (one: string) => pieces.push(one)
  expect(await complete({ provider: OWN, model: OWN.model, messages, stream })).toBe('one two')
  expect(pieces).toEqual(['one ', 'two'])
  expect(sent).toEqual(['http://localhost:11434/v1/chat/completions'])
})
