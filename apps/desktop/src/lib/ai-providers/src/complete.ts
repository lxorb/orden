import { quietly } from '../../platform/src/api'
import { providerFetch } from './fetching'
import { readKey } from './keys'
import { isLocal } from './kinds'
import type { Spent } from './local/heard'
import {
  bodyFor,
  conversationUrl,
  counting,
  cutShort,
  deltaIn,
  endIn,
  headersFor,
  LOGIN,
  type Message,
} from './providers'
import { modelsIn, modelsUrl, type Provider, reachable, type SignedIn, talkable, troubleIn, usable } from './providers'
import { record } from './read'
import { ai } from './store.svelte'
import { sseEvents, sseJson } from './stream'
import { whileSignedIn } from './while-signed-in'

export interface Ask {
  provider: Provider
  model: string
  messages: readonly Message[]
  stream?: (text: string) => void
  named?: (model: string) => void
  spent?: (tokens: Spent) => void
  signal?: AbortSignal
}
export const complete = (ask: Ask): Promise<string> =>
  whileSignedIn(ask.signal, (signal) => completed({ ...ask, signal }))
async function completed(ask: Ask & { signal: AbortSignal }): Promise<string> {
  if (isLocal(ask.provider.kind)) {
    const { askLocal } = await import('./local/ask')
    return await askLocal({ ...ask, provider: { ...ask.provider, kind: ask.provider.kind } })
  }
  const provider = await signedIn({ ...ask.provider, model: ask.model })
  if (!usable(provider)) throw new Error('That provider is not set up yet.')
  const apiKey = await keyFor(provider)
  if (!reachable(provider, !!apiKey)) throw new Error('That provider is not set up yet.')
  const response = await answered(provider, conversationUrl(provider), {
    method: 'POST',
    headers: headersFor(provider, apiKey),
    body: bodyFor(provider, ask.messages),
    signal: ask.signal,
  })
  ask.named?.(provider.model)
  let answer = ''
  let end = ''
  const done = () => {
    end ||= 'stop'
  }
  const count = counting(provider.kind)
  try {
    for await (const event of response.body ? sseEvents(response.body, done) : []) {
      count.heard(event)
      const said = troubleIn(event)
      if (said) throw new Error((await planSaid(provider, 0, record(event).response ?? event)) ?? said)
      end = endIn(provider.kind, event) || end
      const piece = deltaIn(provider.kind, event)
      if (!piece) continue
      answer += piece
      ask.stream?.(piece)
    }
  } finally {
    const spent = count.spent()
    if (spent) ask.spent?.(spent)
  }
  const cut = cutShort(end)
  if (cut) throw new Error(cut)
  return answer
}
export async function signedIn(provider: Provider): Promise<SignedIn> {
  const { id, kind } = provider
  const login = provider[LOGIN] ?? (kind === 'chatgpt' ? await ai.login(id) : (ai.names[id] ?? ''))
  return { ...provider, [LOGIN]: login }
}
export async function keyFor(provider: SignedIn): Promise<string> {
  if (provider.kind !== 'chatgpt') return await readKey(provider)
  const { planToken } = await import('./chatgpt')
  return await planToken(provider)
}
export function wasStopped(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
async function answered(provider: SignedIn, url: string, init: RequestInit): Promise<Response> {
  const response = await providerFetch(url, init).catch((error: unknown) => {
    if (wasStopped(error)) throw error
    throw new Error(`Could not reach ${url}`)
  })
  if (response.ok) return response
  throw new Error(await refusal(sseJson((await response.text().catch(quietly)) ?? ''), response.status, provider))
}
export async function refusal(body: unknown, status: number, provider: SignedIn): Promise<string> {
  const said = (await planSaid(provider, status, body)) ?? troubleIn(body)
  if (said) return said
  return status === 401 || status === 403 ? 'That key was refused.' : `The provider answered ${status}.`
}
async function planSaid(provider: SignedIn, status: number, body: unknown): Promise<string | null> {
  if (provider.kind !== 'chatgpt') return null
  const { planRefusal } = await import('./chatgpt')
  return planRefusal(provider, status, body)
}
export async function listModels(account: Provider, typed?: string): Promise<string[]> {
  const provider = await signedIn(account)
  const apiKey = typed?.trim() ?? (await keyFor(provider))
  if (!reachable(provider, !!apiKey)) throw new Error('That provider is not set up yet.')
  const response = await answered(provider, modelsUrl(provider), { headers: headersFor(provider, apiKey) })
  return talkable(provider.kind, modelsIn(sseJson(await response.text())))
}
