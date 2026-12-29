import type { Api } from './chat/types'
import { usageIn } from './chat/usage'
import { isLocal, KINDS, type ProviderKind } from './kinds'
import { jsonOf, list, record, text } from './read'

export const LOGIN = Symbol('login')
export interface Provider {
  id: string
  kind: ProviderKind
  name: string
  baseUrl?: string
  model: string
  [LOGIN]?: string
}
export type SignedIn = Provider & { [LOGIN]: string }
export interface Message {
  role: 'system' | 'user' | 'assistant'
  content: string
}
interface Wire {
  path(model: string): string
  key(apiKey: string): Record<string, string>
  body(model: string, messages: readonly Message[]): object
  words(event: Record<string, unknown>): string
  ended(event: Record<string, unknown>): string
  usage(event: Record<string, unknown>): unknown
}
const MOST_TOKENS = 32_000
const system = (messages: readonly Message[]) =>
  messages
    .filter((one) => one.role === 'system')
    .map((one) => one.content)
    .join('\n\n')
const said = (messages: readonly Message[]) => messages.filter((one) => one.role !== 'system')
const bearer = (apiKey: string): Record<string, string> => (apiKey ? { authorization: `Bearer ${apiKey}` } : {})
const WIRES: Record<Api, Wire> = {
  anthropic: {
    path: () => '/messages',
    key: (apiKey) => ({
      'anthropic-version': '2023-06-01',
      'x-api-key': apiKey,
      'anthropic-dangerous-direct-browser-access': 'true',
    }),
    body: (model, messages) => ({
      model,
      max_tokens: MOST_TOKENS,
      stream: true,
      system: system(messages) || undefined,
      messages: said(messages),
    }),
    words: ({ type, delta }) => (type === 'content_block_delta' ? text(record(delta).text) : ''),
    ended: ({ type, delta }) => (type === 'message_delta' ? text(record(delta).stop_reason) : ''),
    usage: ({ message, usage }) => usage ?? record(message).usage,
  },
  responses: {
    path: () => '/responses',
    key: bearer,
    body: (model, messages) => ({
      model,
      instructions: system(messages) || undefined,
      input: said(messages),
      store: false,
      stream: true,
    }),
    words: ({ type, delta }) => (type === 'response.output_text.delta' ? text(delta) : ''),
    ended: ({ type, response }) =>
      /^response\.(?:completed|done|incomplete)$/.test(text(type))
        ? text(record(record(response).incomplete_details).reason) || 'stop'
        : '',
    usage: ({ response }) => record(response).usage,
  },
  completions: {
    path: () => '/chat/completions',
    key: bearer,
    body: (model, messages) => ({ model, stream: true, stream_options: { include_usage: true }, messages }),
    words: ({ choices }) => text(record(record(list(choices)[0]).delta).content),
    ended: ({ choices }) => text(record(list(choices)[0]).finish_reason),
    usage: ({ usage }) => usage,
  },
  gemini: {
    path: (model) => `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    key: (apiKey) => (apiKey ? { 'x-goog-api-key': apiKey } : {}),
    body: (_, messages) => ({
      systemInstruction: system(messages) ? { parts: [{ text: system(messages) }] } : undefined,
      contents: said(messages).map((one) => ({
        role: one.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: one.content }],
      })),
    }),
    words: ({ candidates }) =>
      list(record(record(list(candidates)[0]).content).parts)
        .map(record)
        .map((part) => (part.thought === true ? '' : text(part.text)))
        .join(''),
    ended: ({ candidates, promptFeedback }) =>
      text(record(promptFeedback).blockReason) ? 'SAFETY' : text(record(list(candidates)[0]).finishReason),
    usage: ({ usageMetadata }) => usageMetadata,
  },
}
function wireOf(kind: ProviderKind): Wire {
  const { api, name } = KINDS[kind]
  if (!api) throw new Error(`${name} has no address`)
  return WIRES[api]
}
const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|\[::1\])(?=[:/]|$)/i
export function apiRoot({ kind, baseUrl = '' }: Provider): string {
  if (kind !== 'compatible') return KINDS[kind].root
  const typed = baseUrl.trim().replace(/\/+$/, '').replace(LOOPBACK, 'http://localhost')
  return !typed || /\/v\d+$/.test(typed) ? typed : `${typed}/v1`
}
export function usable(provider: Provider): boolean {
  return isLocal(provider.kind) || (!!provider.model && !!apiRoot(provider))
}
export function reachable(provider: Provider, keyed: boolean): boolean {
  return isLocal(provider.kind) || (!!apiRoot(provider) && (provider.kind === 'compatible' || keyed))
}
export function transcribes(provider: Provider): boolean {
  return (provider.kind === 'openai' || provider.kind === 'compatible') && !!apiRoot(provider)
}
export function conversationUrl(provider: Provider, model = provider.model): string {
  return apiRoot(provider) + wireOf(provider.kind).path(model)
}
export function modelsUrl(provider: Provider): string {
  return `${apiRoot(provider)}/models${provider.kind === 'gemini' ? '?pageSize=1000' : ''}`
}
export function compactUrl(provider: Provider): string {
  return `${apiRoot(provider)}/responses/compact`
}
export function heardUrl(provider: Provider): string {
  return `${apiRoot(provider)}/audio/transcriptions`
}
export function headersWithoutType({ kind }: Provider, apiKey: string): Record<string, string> {
  return wireOf(kind).key(apiKey)
}
export function headersFor(provider: Provider, apiKey: string): Record<string, string> {
  return { 'content-type': 'application/json', ...headersWithoutType(provider, apiKey) }
}
export function bodyFor({ kind, model }: Provider, messages: readonly Message[]): string {
  return jsonOf(wireOf(kind).body(model, messages))
}
export function deltaIn(kind: ProviderKind, event: unknown): string {
  return wireOf(kind).words(record(event))
}
export function endIn(kind: ProviderKind, event: unknown): string {
  return wireOf(kind).ended(record(event))
}
export function counting(kind: ProviderKind) {
  const wire = wireOf(kind)
  let said: Record<string, unknown> | null = null
  return {
    heard(event: unknown): void {
      const now = Object.entries(record(wire.usage(record(event)))).filter(([, value]) => value != null)
      if (now.length) said = { ...said, ...Object.fromEntries(now) }
    },
    spent: () => said && usageIn(KINDS[kind].api ?? 'completions', said),
  }
}
const TOO_LONG = /^(?:max_tokens|model_context_window_exceeded|max_output_tokens|length|MAX_TOKENS)$/
const DECLINED = /^(?:refusal|content_filter|SAFETY|RECITATION|BLOCKLIST|PROHIBITED_CONTENT|SPII|LANGUAGE)$/
export function cutShort(end: string): string | null {
  if (!end) return 'The connection closed before the answer was finished.'
  if (TOO_LONG.test(end)) return 'Length limit'
  return DECLINED.test(end) ? 'Declined' : null
}
export function troubleIn(body: unknown): string | null {
  if (Array.isArray(body)) return troubleIn(body[0])
  const { type, response, message, error } = record(body)
  if (type === 'response.failed') return troubleIn(response) ?? 'response.failed'
  if (type === 'error' && text(message)) return text(message)
  return typeof error === 'string' ? error : text(record(error).message) || null
}
export function modelsIn(body: unknown): string[] {
  const { data, models } = record(body)
  const names = list(data ?? models)
    .map(record)
    .map(({ id, slug, visibility, name, supportedGenerationMethods: methods }) => {
      if (visibility !== undefined && visibility !== 'list') return ''
      if (!Array.isArray(methods)) return text(slug ?? id)
      return methods.includes('generateContent') ? text(name).replace(/^models\//, '') : ''
    })
    .filter(Boolean)
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}
export const NOT_CHAT =
  /embedding|whisper|tts|dall-e|moderation|transcribe|audio|realtime|image|search|babbage|davinci/i
interface Models {
  silent?: RegExp
  known: RegExp
  families: readonly string[]
}
const GPT: Models = {
  silent: NOT_CHAT,
  known: /^gpt-(?<major>\d+)(?:\.(?<minor>\d+))?(?<later>-mini)?$/,
  families: [],
}
const MODELS: Partial<Record<ProviderKind, Models>> = {
  openai: GPT,
  chatgpt: GPT,
  anthropic: {
    known: /^claude-(?<family>sonnet|opus|haiku)-(?<major>\d+)(?:-(?<minor>\d{1,2}))?(?<later>-\d{8})?$/,
    families: ['sonnet', 'opus', 'haiku'],
  },
  gemini: {
    silent:
      /embedding|imagen|veo|lyria|tts|image|live|native-audio|transcribe|translate|robotics|aqa|deep-research|antigravity|computer-use/i,
    known:
      /^gemini-(?<major>\d+)(?:\.(?<minor>\d+))?-(?:(?<family>pro|argon|flash|flash-lite)(?<later>-preview)?|[a-z]+)$/,
    families: ['pro', 'argon', 'flash', 'flash-lite'],
  },
}
export function talkable(kind: ProviderKind, ids: readonly string[]): string[] {
  const silent = MODELS[kind]?.silent
  return ids.filter((id) => !silent?.test(id))
}
function rankOf(kind: ProviderKind, id: string): number[] | null {
  const { known, families = [] } = MODELS[kind] ?? {}
  const named = known?.exec(id)?.groups
  if (!named) return null
  const family = named.family ? families.indexOf(named.family) : 1
  const version = [-Number(named.major), -Number(named.minor ?? 0)]
  const rank = kind === 'anthropic' ? [family, ...version] : [...version, family]
  return [...rank, named.later ? 1 : 0]
}
export function firstModel(kind: ProviderKind, ids: readonly string[]): string | null {
  const offered = talkable(kind, ids)
  const [first] = offered
    .flatMap((id) => {
      const rank = rankOf(kind, id)
      return rank ? [{ id, rank }] : []
    })
    .sort((a, b) => a.rank.map((one, at) => one - (b.rank[at] ?? 0)).find((by) => by !== 0) ?? 0)
  return first?.id ?? offered[0] ?? null
}
export function stuck({ kind, model }: Provider): boolean {
  return !!model && !talkable(kind, [model]).length
}
