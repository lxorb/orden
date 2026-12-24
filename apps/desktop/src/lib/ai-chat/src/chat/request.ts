import { unawaited } from '@orden/contracts'
import {
  keyFor,
  headersFor,
  providerFetch,
  reachable,
  refusal,
  type SignedIn,
  usable,
  sseJson,
  record,
  text,
  wasStopped,
} from '../../../ai-providers/src/api'
import { until } from './stopping'

export class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly param: string,
    readonly code: string,
  ) {
    super(message)
    this.name = 'Refused'
  }
}
async function headers(
  provider: SignedIn,
  extra: Record<string, string> | undefined,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  if (!usable({ ...provider, model: provider.model || '-' })) {
    throw new Error('That provider is not set up yet.')
  }
  const apiKey = await until(signal, keyFor(provider))
  if (!reachable(provider, !!apiKey)) throw new Error('That provider is not set up yet.')
  return { ...headersFor(provider, apiKey), ...extra }
}
const AGAIN = new Set([408, 409, 429])
export const TRIES = 4
const FIRST_WAIT = 500
const LONGEST_STEP = 8_000
const LONGEST_WAIT = 60_000
export const pacing = {
  sleep: (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms)),
  random: Math.random,
}
function waitOf(response: Response | null, tries: number, now = Date.now()): number {
  const ms = Number(response?.headers.get('retry-after-ms') ?? NaN)
  if (Number.isFinite(ms) && ms >= 0) return ms
  const said = response?.headers.get('retry-after')?.trim() ?? ''
  if (/^\d+(?:\.\d+)?$/.test(said)) return Number(said) * 1000
  const at = said ? Date.parse(said) : NaN
  if (Number.isFinite(at)) return Math.max(0, at - now)
  const step = Math.min(LONGEST_STEP, FIRST_WAIT * 2 ** tries)
  return Math.round(step * (0.5 + pacing.random() / 2))
}
function goesAgain(status: number): boolean {
  return AGAIN.has(status) || status >= 500
}
export async function request(
  provider: SignedIn,
  url: string,
  init: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string> },
  signal: AbortSignal,
): Promise<Response> {
  const sent = await headers(provider, init.headers, signal)
  for (let tries = 0; ; tries++) {
    const answered = await until(
      signal,
      providerFetch(url, {
        method: init.method ?? 'POST',
        headers: sent,
        ...(init.body === undefined ? {} : { body: init.body }),
        signal,
      }).catch((error: unknown) => {
        if (wasStopped(error)) throw error
        return new Error(`Could not reach ${url}`)
      }),
    )
    const response = answered instanceof Error ? null : answered
    if (response?.ok) return response
    const last = tries + 1 >= TRIES
    if (response && (last || !goesAgain(response.status))) throw await refusalOf(response, provider, signal)
    const wait = waitOf(response, tries)
    if (last || wait > LONGEST_WAIT) {
      throw answered instanceof Error ? answered : await refusalOf(answered, provider, signal)
    }
    if (response?.body) unawaited(response.body.cancel().catch(() => undefined))
    await until(signal, pacing.sleep(wait))
  }
}
async function refusalOf(response: Response, provider: SignedIn, signal: AbortSignal): Promise<Refused> {
  const said = await until(
    signal,
    response.text().catch(() => ''),
  )
  return await refusalIn(sseJson(said), response.status, provider, signal)
}
export async function refusalIn(
  body: unknown,
  status: number,
  provider: SignedIn,
  signal: AbortSignal,
): Promise<Refused> {
  const error = record(record(body).error)
  const code = typeof error.code === 'string' ? error.code : text(error.type)
  return new Refused(await until(signal, refusal(body, status, provider)), status, text(error.param), code)
}
