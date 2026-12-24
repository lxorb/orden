import { base64 } from '@orden/pass/bytes'
import { Channel } from '../../crate/src/api'
import { invoke } from '../../platform/src/api'
import { reason, record } from './read'

interface Head {
  status: number
  headers: [string, string][]
}
const NO_BODY = new Set([101, 204, 205, 304])
let next = Math.floor(Math.random() * 2 ** 31)
const bytesOf = (text: string) => Uint8Array.from(atob(text), (one) => one.charCodeAt(0))
const failure = (error: unknown) => new TypeError(reason(error), { cause: error })
export async function nativeFetch(url: string, init: RequestInit): Promise<Response> {
  const { signal, ...rest } = init
  const request = new Request(url, rest)
  const sent = request.body ? new Uint8Array(await request.arrayBuffer()) : null
  signal?.throwIfAborted()
  const id = (next = (next + 1) >>> 0)
  let open = true
  let control: ReadableStreamDefaultController<Uint8Array> | null = null
  let refuse: (why: unknown) => void = () => undefined
  const refused = new Promise<never>((_, no) => (refuse = no))
  refused.catch(() => undefined)
  const close = (why?: unknown) => {
    open = false
    signal?.removeEventListener('abort', aborted)
    if (why === undefined) control?.close()
    else control?.error(why)
  }
  const halt = (why: unknown) => {
    if (!open) return
    close(why)
    refuse(why)
    void invoke('ai_fetch_stop', { id }).catch(() => undefined)
  }
  const aborted = () => halt(signal?.reason)
  const body = new ReadableStream<Uint8Array>({
    start: (held) => {
      control = held
    },
    cancel: () => halt(new DOMException('The request was stopped.', 'AbortError')),
  })
  signal?.addEventListener('abort', aborted, { once: true })
  const output = new Channel<unknown>()
  output.onmessage = (value) => {
    const { data, end, error } = record(value)
    if (!open) return
    if (typeof data === 'string') control?.enqueue(bytesOf(data))
    else if (end === true) close()
    else if (typeof error === 'string') close(new TypeError(error))
  }
  const asked = invoke<Head>('ai_fetch', {
    id,
    url: request.url,
    method: request.method,
    headers: [...request.headers],
    body: sent ? base64(sent) : null,
    output,
  }).catch((error: unknown) => {
    if (open) close(error)
    throw failure(error)
  })
  const { status, headers } = await Promise.race([refused, asked])
  try {
    return new Response(NO_BODY.has(status) ? null : body, { status, headers })
  } catch (error) {
    halt(error)
    throw failure(error)
  }
}
