import { siteBrand } from '../../ui-kit/src/api'
import { KINDS, MAKERS, type ProviderKind } from './kinds'
import type { Provider } from './providers'

const NAMES: readonly [RegExp, string][] = [
  [/claude|anthropic|opus|sonnet|haiku/i, 'claude'],
  [/\bgpt|chatgpt|codex|\bo[1-9](?:\b|-)|openai/i, 'openai'],
  [/gemini|gemma/i, 'googlegemini'],
  [/mistral|mixtral|codestral|magistral|devstral/i, 'mistralai'],
  [/deepseek/i, 'deepseek'],
  [/llama/i, 'meta'],
  [/qwen/i, 'qwen'],
  [/kimi|moonshot/i, 'moonshotai'],
  [/minimax/i, 'minimax'],
  [/sonar|perplexity/i, 'perplexity'],
]
const brandIn = (names: typeof NAMES, name: string) => names.find(([words]) => words.test(name))?.[1] ?? null
const brandOf = (kind: ProviderKind) => MAKERS[KINDS[kind].maker].brand
export function providerBrand(kind: ProviderKind | null | undefined, model: string): string | null {
  return brandIn(NAMES, model.split('/').at(-1) ?? model) ?? (kind ? brandOf(kind) : null)
}
const HOSTS: Readonly<Record<string, string>> = {
  googleapis: 'googlegemini',
  mistral: 'mistralai',
  moonshot: 'moonshotai',
  anthropic: 'claude',
}
const PORTS: Readonly<Record<string, string>> = {
  '11434': 'ollama',
  '1234': 'lmstudio',
}
const SERVERS: readonly [RegExp, string][] = [
  [/ollama/i, 'ollama'],
  [/lm ?studio/i, 'lmstudio'],
  [/open ?router/i, 'openrouter'],
  [/vllm/i, 'vllm'],
  [/hugging ?face/i, 'huggingface'],
  [/google/i, 'googlegemini'],
  ...NAMES,
]
const KNOWN: ReadonlySet<string> = new Set([
  ...Object.values(HOSTS),
  ...Object.values(PORTS),
  ...SERVERS.map(([, brand]) => brand),
  'nvidia',
])
export function accountBrand(account: Pick<Provider, 'kind' | 'baseUrl' | 'name'>): string | null {
  if (account.kind !== 'compatible') return brandOf(account.kind)
  const site = siteBrand(account.baseUrl)
  const host = site === null ? null : (HOSTS[site] ?? site)
  if (host !== null && KNOWN.has(host)) return host
  const port = /^https?:\/\/[^/]*:(\d+)/i.exec(account.baseUrl?.trim() ?? '')?.[1] ?? ''
  return PORTS[port] ?? brandIn(SERVERS, account.name) ?? host
}
