import { api, account } from '../../../accounts/src/api'
import { asRecord, found, parsed, quietly } from '../../../platform/src/api'
import {
  headersWithoutType,
  heardUrl,
  type Provider,
  providerFetch,
  reachable,
  readKey,
  type SignedIn,
  signedIn,
  transcriberNow,
  troubleIn,
} from '../../../ai-providers/src/api'
import { mono, pieces, RATE, wavOf } from './wav'

const FILE_SECONDS = 60
const MOST_DECODED = 12 * 1024 * 1024
const TRIES = 3
const HEARD_WITHIN = 120_000
export interface Words {
  text: string
  language: string
}
const MODELS: Record<'openai' | 'compatible', readonly string[]> = {
  openai: ['gpt-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'],
  compatible: ['whisper-1'],
}
const answering = new WeakMap<Provider, string>()
function modelsFor(provider: Provider): string[] {
  const listed = provider.kind === 'openai' ? MODELS.openai : MODELS.compatible
  const own = provider.model && !listed.includes(provider.model) ? [provider.model] : []
  const every = [...listed, ...own]
  const remembered = answering.get(provider)
  return remembered ? [remembered, ...every.filter((one) => one !== remembered)] : every
}
export function transcribedBy(): string {
  const provider = __AI__ ? transcriberNow() : null
  return (provider && modelsFor(provider)[0]) ?? 'whisper'
}
async function heardByProvider(
  provider: Provider,
  signed: SignedIn,
  wav: Uint8Array<ArrayBuffer>,
  prompt: string,
): Promise<Words> {
  const apiKey = await readKey(signed)
  if (!reachable(provider, !!apiKey)) throw new Error('That provider is not set up yet.')
  let refused: Error | null = null
  for (const model of modelsFor(provider)) {
    const form = new FormData()
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'said.wav')
    form.append('model', model)
    form.append('response_format', model === 'whisper-1' ? 'verbose_json' : 'json')
    if (prompt) form.append('prompt', prompt)
    const answer = await providerFetch(heardUrl(provider), {
      method: 'POST',
      headers: headersWithoutType(provider, apiKey),
      body: form,
      signal: AbortSignal.timeout(HEARD_WITHIN),
    })
      .then(async (response) => ({ ok: response.ok, status: response.status, said: await response.text() }))
      .catch(quietly)
    if (!answer) throw new Error(`Could not reach ${heardUrl(provider)}`)
    const { ok, status, said } = answer
    if (!ok) {
      refused = new Error(refusal(status, said))
      if (!/model/i.test(said)) throw refused
      if (answering.get(provider) === model) answering.delete(provider)
      continue
    }
    const words = wordsIn(said)
    if (!words) throw new Error(refusal(status, said))
    answering.set(provider, model)
    return words
  }
  throw refused ?? new Error('The provider answered 0.')
}
function wordsIn(body: string): Words | null {
  const plain = body.trim()
  if (plain && !plain.startsWith('{')) return worded(plain)
  const { text, language } = asRecord(parsed(plain))
  return worded(text, language)
}
function worded(text: unknown, language?: unknown): Words | null {
  return typeof text === 'string' ? { text, language: typeof language === 'string' ? language : '' } : null
}
function refusal(status: number, body: string): string {
  const said = troubleIn(parsed(body))
  if (said) return said
  if (status === 401 || status === 403) return 'That key was refused.'
  return `The provider answered ${status}.`
}
export interface Hearing {
  prompt?: string
  road?: 'provider' | 'account'
  tries?: number
}
export async function heardPiece(wav: Uint8Array<ArrayBuffer>, hearing: Hearing = {}): Promise<Words> {
  const provider = !__AI__ || hearing.road === 'account' ? null : transcriberNow()
  const { me } = account
  if (!provider && (!me || hearing.road === 'provider')) {
    throw new Error(
      __AI__ ? 'Add an AI provider or sign in to turn speech into words.' : 'Sign in to turn speech into words.',
    )
  }
  const prompt = hearing.prompt ?? ''
  const tries = hearing.tries ?? TRIES
  const signed = __AI__ && provider ? await signedIn(provider) : null
  const once = async (): Promise<Words> => {
    if (__AI__ && provider && signed) return await heardByProvider(provider, signed, wav, prompt)
    const { said, language } = asRecord(await api.askPiece(me ?? '', wav, prompt))
    const words = worded(said === null ? '' : said, language)
    if (!words) throw new TypeError('an answer without words')
    return words
  }
  let refused: unknown
  const heard = await found(() => once().catch((error: unknown) => ((refused = error), null)), { tries })
  if (!heard) throw refused
  return heard
}
export async function wordsInFile(bytes: ArrayBuffer): Promise<Words> {
  if (bytes.byteLength > MOST_DECODED) {
    throw new Error('That recording is too long to turn into words in one go.')
  }
  const samples = await decoded(bytes)
  const said: string[] = []
  let language = ''
  for (const part of pieces(samples, FILE_SECONDS * RATE)) {
    const heard = await heardPiece(wavOf(part))
    if (heard.text) said.push(heard.text)
    if (!language) language = heard.language
  }
  return { text: said.join('\n\n'), language }
}
async function decoded(bytes: ArrayBuffer): Promise<Float32Array> {
  const context = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: RATE })
  const buffer = await context.decodeAudioData(bytes.slice(0))
  return mono(Array.from({ length: buffer.numberOfChannels }, (_, one) => buffer.getChannelData(one)))
}
