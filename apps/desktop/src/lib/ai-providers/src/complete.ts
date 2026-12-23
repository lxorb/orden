import { providerFetch } from './fetching'
import { readKey } from './keys'
import { askUrl, bodyFor, deltaIn, headersFor, isLocal, LOGIN, type Message, modelsIn } from './providers'
import { modelsUrl, type Provider, reachable, type SignedIn, talkable, troubleIn, usable } from './providers'
import { list, record, text } from './read'
import { ai } from './store.svelte'
import { sseEvents, sseJson } from './stream'

export interface Ask {
  provider: Provider
  model: string
  messages: readonly Message[]
  stream?: (text: string) => void
  named?: (model: string) => void
  signal?: AbortSignal
}
export async function complete(ask: Ask): Promise<string> {
  if (isLocal(ask.provider.kind)) {
    const { askLocal } = await import('./local/ask')
    return await askLocal({ ...ask, provider: { ...ask.provider, kind: ask.provider.kind } })
  }
  const provider = await signedIn({ ...ask.provider, model: ask.model })
  if (!usable(provider)) throw new Error('That provider is not set up yet.')
  const apiKey = await keyFor(provider)
  if (!reachable(provider, !!apiKey)) throw new Error('That provider is not set up yet.')
  const streaming = !!ask.stream || provider.kind === 'chatgpt' || provider.kind === 'gemini'
  const response = await providerFetch(askUrl(provider), {
    method: 'POST',
    headers: headersFor(provider, apiKey),
    body: bodyFor(provider, ask.messages, streaming),
    ...(ask.signal ? { signal: ask.signal } : {}),
  }).catch((error: unknown) => {
    if (wasStopped(error)) throw error
    throw new Error(`Could not reach ${askUrl(provider)}`)
  })
  if (!response.ok) throw new Error(await refusal(response, provider))
  ask.named?.(provider.model)
  if (!streaming || !response.body) return whole(await response.text(), provider)
  return await streamed(response.body, provider, ask.stream)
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
async function refusal(response: Response, provider: SignedIn): Promise<string> {
  const body = sseJson(await response.text().catch(() => ''))
  const plan = await planSaid(provider, response.status, body)
  if (plan) return plan
  const said = troubleIn(body)
  if (said) return said
  if (response.status === 401 || response.status === 403) return 'That key was refused.'
  return `The provider answered ${response.status}.`
}
async function planSaid(provider: SignedIn, status: number, body: unknown): Promise<string | null> {
  if (provider.kind !== 'chatgpt') return null
  const { planRefusal } = await import('./chatgpt')
  return planRefusal(provider, status, body)
}
function whole(answered: string, provider: Provider): string {
  const body = sseJson(answered)
  const said = troubleIn(body)
  if (said) throw new Error(said)
  const { content, choices } = record(body)
  if (provider.kind === 'anthropic')
    return list(content)
      .map((one) => text(record(one).text))
      .join('')
  return text(record(record(list(choices)[0]).message).content)
}
async function streamed(
  body: ReadableStream<Uint8Array>,
  provider: SignedIn,
  wrote: ((text: string) => void) | undefined,
): Promise<string> {
  let answer = ''
  for await (const event of sseEvents(body)) {
    const said = troubleIn(event)
    if (said) throw new Error((await planSaid(provider, 0, record(event).response ?? event)) ?? said)
    const piece = deltaIn(provider.kind, event)
    if (!piece) continue
    answer += piece
    wrote?.(piece)
  }
  return answer
}
export async function listModels(account: Provider, signal?: AbortSignal): Promise<string[]> {
  const provider = await signedIn(account)
  const apiKey = await keyFor(provider)
  if (!reachable(provider, !!apiKey)) throw new Error('That provider is not set up yet.')
  const response = await providerFetch(modelsUrl(provider), {
    headers: headersFor(provider, apiKey),
    ...(signal ? { signal } : {}),
  }).catch((error: unknown) => {
    if (wasStopped(error)) throw error
    throw new Error(`Could not reach ${modelsUrl(provider)}`)
  })
  if (!response.ok) throw new Error(await refusal(response, provider))
  return talkable(provider.kind, modelsIn(sseJson(await response.text())))
}
