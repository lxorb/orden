import { expect, test } from 'vitest'
import { accountBrand, providerBrand } from './provider-brand'

test.each([
  ['anthropic', 'claude-sonnet-4-5', 'claude'],
  ['compatible', 'anthropic/claude-opus-4', 'claude'],
  ['compatible', 'openai/o3-mini', 'openai'],
  ['compatible', 'google/gemini-2.5-pro', 'googlegemini'],
  ['compatible', 'meta-llama/llama-3.3-70b', 'meta'],
  ['claude-code', 'default', 'claude'],
  ['chatgpt', 'auto', 'openai'],
  ['compatible', 'my-own-model', null],
  [null, '', null],
] as const)('%s with %s wears the mark of %s', (kind, model, brand) => {
  expect(providerBrand(kind, model)).toBe(brand)
})
test.each([
  ['https://openrouter.ai/api/v1', '', 'openrouter'],
  ['https://api.mistral.ai/v1', 'Work', 'mistralai'],
  ['https://generativelanguage.googleapis.com/v1beta/openai', '', 'googlegemini'],
  ['https://router.huggingface.co/v1', '', 'huggingface'],
  ['https://api.moonshot.ai/v1', '', 'moonshotai'],
  ['http://127.0.0.1:11434/v1', 'My models', 'ollama'],
  ['http://localhost:1234/v1', '', 'lmstudio'],
  ['http://10.0.0.5:8080/v1', 'Ollama on the desktop', 'ollama'],
  ['', 'Mistral', 'mistralai'],
  ['http://10.0.0.5:8080/v1', 'Work gateway', null],
])('a server at "%s" called "%s" wears the mark of %s', (baseUrl, name, brand) => {
  expect(accountBrand({ kind: 'compatible', baseUrl, name })).toBe(brand)
  expect(accountBrand({ kind: 'codex', baseUrl, name })).toBe('openai')
})
