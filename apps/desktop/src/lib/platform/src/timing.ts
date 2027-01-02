import { eachAlone, owes, writing } from '../../parting/src/api'
import { ROOM_WAITS, SAVE_AT_MOST, waitBefore, type Waits } from './backoff'
import { isMobile } from './tauri'

export const waited = (ms = 0): Promise<void> => new Promise((go) => setTimeout(go, ms))
export type Passed = () => number
export const longAgo: Passed = () => Infinity
export function sinceNow(): Passed {
  const at = Date.now()
  const ran = performance.now()
  return () => Math.max(Date.now() - at, performance.now() - ran)
}
const APART = 1_000
export function sinceKept(read: () => string | null): Passed {
  let kept: string | null = null
  let passed = longAgo
  return () => {
    const text = read()
    if (text !== kept) {
      kept = text
      const before = Date.now() - Number.parseInt(text ?? '')
      const here = sinceNow()
      passed = before > -APART ? () => Math.max(0, before) + here() : longAgo
    }
    return passed()
  }
}
const LONGEST = 2 ** 31 - 1
export interface Later {
  (): void
  cancel(): void
  flush(): void
}
function later(ask: (fire: () => void) => void, stop: () => void, waiting: () => boolean, run: () => void): Later {
  const fire = () => {
    stop()
    run()
  }
  return Object.assign(() => ask(fire), {
    cancel: stop,
    flush: () => {
      if (waiting()) fire()
    },
  })
}
const putOff = new Set<Later>()
owes('work', () => eachAlone([...putOff], (one) => one.flush()))
type Wait = number | (() => number)
export function afterQuiet(run: (() => void) | (() => Promise<unknown>), ms: Wait, atMost = SAVE_AT_MOST): Later {
  const write = () => {
    const work: unknown = run()
    if (work instanceof Promise) writing(work)
  }
  return quiet(write, ms, atMost, true)
}
export const sentQuiet = (run: () => void, ms: Wait): Later => quiet(run, ms, SAVE_AT_MOST, false)
export function whenQuiet(run: () => void, ms: Wait, atMost = Number.POSITIVE_INFINITY): Later {
  return quiet(run, ms, atMost, false)
}
function quiet(run: () => void, ms: Wait, atMost: number, owed: boolean): Later {
  let timer: ReturnType<typeof setTimeout> | undefined
  let asking: Passed | undefined
  const stop = () => {
    clearTimeout(timer)
    timer = asking = undefined
    putOff.delete(one)
  }
  const ask = (fire: () => void) => {
    clearTimeout(timer)
    asking ??= sinceNow()
    const wait = typeof ms === 'number' ? ms : ms()
    timer = setTimeout(fire, Math.max(0, Math.min(wait, Math.max(wait, atMost) - asking(), LONGEST)))
    if (owed) putOff.add(one)
  }
  const one = later(ask, stop, () => timer !== undefined, run)
  return one
}
export function inTime(work: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((answer, fail) => {
    const late = whenQuiet(() => answer(false), ms)
    late()
    work.then(() => answer(true), fail).finally(() => late.cancel())
  })
}
const away = () => typeof document !== 'undefined' && document.visibilityState === 'hidden' && isMobile
export function inFront(run: () => void, ms: number, owed = () => false): () => void {
  const back = () => {
    if (away()) return
    stop()
    stop = inFront(run, 0, owed)
  }
  const due = whenQuiet(() => {
    if (!away() || owed()) {
      run()
      return
    }
    document.addEventListener('visibilitychange', back)
    stop = () => document.removeEventListener('visibilitychange', back)
  }, ms)
  let stop = () => due.cancel()
  due()
  return () => stop()
}
export function everyInFront(run: () => void, ms: number, owed?: () => boolean): () => void {
  let stop: () => void
  const next = () => {
    const due = () => {
      next()
      run()
    }
    stop = inFront(due, ms, owed)
  }
  next()
  return () => stop()
}
const ifSeen = (run: () => void) => () => {
  if (document.visibilityState === 'visible') run()
}
export function whenBack(run: () => void): () => void {
  const back = ifSeen(run)
  document.addEventListener('visibilitychange', back)
  return () => document.removeEventListener('visibilitychange', back)
}
export function whenReached(run: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const page = typeof document === 'undefined' ? null : document
  const online = () => run()
  const looked = () => {
    if (page?.visibilityState !== 'hidden') run()
  }
  window.addEventListener('online', online)
  window.addEventListener('focus', looked)
  page?.addEventListener('visibilitychange', looked)
  return () => {
    window.removeEventListener('online', online)
    window.removeEventListener('focus', looked)
    page?.removeEventListener('visibilitychange', looked)
  }
}
export function every(run: () => void, ms: number): () => void {
  const timer = setInterval(run, ms)
  return () => clearInterval(timer)
}
export function everyHiddenToo(run: () => void, ms: number): () => void {
  if (typeof Worker === 'function' && typeof URL.createObjectURL === 'function') {
    try {
      const source = `setInterval(() => postMessage(0), ${String(ms)})`
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
      const worker = new Worker(url)
      URL.revokeObjectURL(url)
      worker.onmessage = run
      return () => worker.terminate()
    } catch {
      // A policy that refuses a worker: the page's own clock.
    }
  }
  return every(run, ms)
}
export function whileSeen(run: () => void, ms: number): void {
  whenReached(run)
  every(ifSeen(run), ms)
}
export interface Retrying {
  again: (waits?: Waits) => void
  now: () => void
  rest: () => void
}
export function after(run: () => void, ms: number): () => void {
  const due = whenQuiet(run, ms)
  due()
  return () => due.cancel()
}
const LOOKS = 60_000
export const atMoment = (at: number, run: () => void) => onceNone(() => at - Date.now(), run)
export function oncePassed(ms: number, run: () => void): () => void {
  const passed = sinceNow()
  return onceNone(() => ms - passed(), run)
}
function onceNone(left: () => number, run: () => void): () => void {
  const wait = () => after(look, Math.min(LOOKS, Math.max(0, left())))
  const look = () => {
    rest()
    if (left() > 0) {
      rest = wait()
      return
    }
    unheard()
    run()
  }
  let rest = wait()
  const unheard = whenReached(look)
  return () => {
    rest()
    unheard()
  }
}
const hiddenNow = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
interface Trying {
  waits?: Waits
  after?: typeof after
  reached?: typeof whenReached
  hidden?: () => boolean
}
export function retrying(run: () => void, on: Trying = {}): Retrying {
  let tries = 0
  let waiting: (() => void)[] = []
  const wake = () => {
    for (const stop of waiting) stop()
    waiting = []
  }
  const rest = () => {
    wake()
    tries = 0
  }
  const now = () => {
    rest()
    run()
  }
  const again = (waits = on.waits ?? ROOM_WAITS) => {
    if (waiting.length) return
    const due = () => {
      wake()
      run()
    }
    const wait = waitBefore(waits, ++tries, (on.hidden ?? hiddenNow)())
    waiting = [(on.reached ?? whenReached)(now), (on.after ?? after)(due, wait)]
  }
  return { again, now, rest }
}
type Found<T> = T | null
interface Finding extends Trying {
  tries?: number
  within?: number
  signal?: AbortSignal
}
export function found<T>(look: () => Found<T> | Promise<Found<T>>, on: Finding = {}): Promise<Found<T>> {
  const { signal, tries = Infinity, within = Infinity } = on
  const passed = sinceNow()
  let left = tries
  let stop = (): void => undefined
  return new Promise<Found<T>>((done, failed) => {
    const looked = (one: Found<T>) => {
      left -= 1
      if (one !== null || left <= 0 || passed() >= within) done(one)
      else if (!signal?.aborted) retry.again()
    }
    const retry = retrying(() => void (async () => look())().then(looked, failed), on)
    stop = () => {
      retry.rest()
      done(null)
    }
    signal?.addEventListener('abort', stop, { once: true })
    if (signal?.aborted) stop()
    else retry.now()
  }).finally(() => signal?.removeEventListener('abort', stop))
}
export function onceAFrame(run: () => void): Later {
  let frame: number | undefined
  const stop = () => {
    if (frame === undefined) return
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    else clearTimeout(frame as unknown as ReturnType<typeof setTimeout>)
    frame = undefined
  }
  const ask = (fire: () => void) => {
    frame ??=
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(fire)
        : (setTimeout(fire, 0) as unknown as number)
  }
  return later(ask, stop, () => frame !== undefined, run)
}
export const SILENT_AT_MOST = 20_000
export const ANSWERS_WITHIN = 120_000
export const BYTES_WITHIN = 30 * 60_000
export const LATE = 'the account did not answer in time'
const NO_BODY: ReadonlySet<number> = new Set([101, 103, 204, 205, 304])
export const BASE: string = import.meta.env.VITE_ORDEN_API ?? 'https://orden.so'
export const HOMES = BASE ? [BASE] : ['', (globalThis as { location?: Location }).location?.origin ?? '']
const toAccount = (url: string) => HOMES.some((home) => ['/v1/', '/v2/'].some((at) => url.startsWith(`${home}${at}`)))
function naming(input: string | Request, init: RequestInit): RequestInit {
  const [url, held] = typeof input === 'string' ? [input] : [input.url, input.headers]
  if (!toAccount(url)) return init
  const headers = new Headers(init.headers ?? held)
  headers.set('x-orden-app', __APP_VERSION__)
  return { ...init, headers }
}
const READS: ReadonlySet<string> = new Set(['GET', 'HEAD'])
export async function fetchInTime(
  input: string | Request,
  init: RequestInit = {},
  within: number | null = ANSWERS_WITHIN,
): Promise<Response> {
  const giving = new AbortController()
  const method = init.method ?? (typeof input === 'string' ? 'GET' : input.method)
  const whole = READS.has(method) ? null : within
  const late = whenQuiet(() => giving.abort(), whole ?? SILENT_AT_MOST)
  const heard = whole === null ? late : () => undefined
  late()
  const asked = init.signal ?? (typeof input === 'string' ? null : input.signal)
  const stopped = () => giving.abort(asked?.reason)
  if (asked?.aborted) stopped()
  else asked?.addEventListener('abort', stopped, { once: true })
  try {
    const response = await fetch(input, { ...naming(input, init), signal: giving.signal })
    heard()
    const coming = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform: (bytes, out) => {
        heard()
        out.enqueue(bytes)
      },
    })
    const bytes = await new Response(response.body?.pipeThrough(coming) ?? null).arrayBuffer()
    return new Response(NO_BODY.has(response.status) ? null : bytes, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  } catch (error) {
    if (giving.signal.aborted && !asked?.aborted) throw new TypeError(LATE, { cause: error })
    throw error
  } finally {
    late.cancel()
    asked?.removeEventListener('abort', stopped)
  }
}
const CODE = /\.(?:js|css|wasm)(?:\?|$)/
const ON_TIME = SILENT_AT_MOST + 2_000
export class CodeLate extends TypeError {
  constructor(readonly comes: Promise<boolean>) {
    super('a part of the app did not arrive in time')
  }
}
const coming = new Set<() => void>()
let heardFrom = longAgo
let files: PerformanceObserver | undefined
const silence = whenQuiet(() => {
  if (heardFrom() > ON_TIME) heard()
  else for (const late of [...coming]) late()
}, SILENT_AT_MOST)
function heard(): void {
  heardFrom = sinceNow()
  silence()
}
function fileEnds(): PerformanceObserver | undefined {
  if (typeof PerformanceObserver !== 'function') return undefined
  return new PerformanceObserver((came) => {
    if (came.getEntries().some(({ name }) => CODE.test(name))) heard()
  })
}
export function codeInTime<T>(loading: Promise<T>): Promise<T> {
  return new Promise<T>((go, stop) => {
    const over = () => {
      if (!coming.delete(late) || coming.size) return
      silence.cancel()
      files?.disconnect()
    }
    const late = () => {
      over()
      const comes = loading.then(
        () => true,
        () => false,
      )
      stop(new CodeLate(comes))
    }
    if (!coming.size) (files ??= fileEnds())?.observe({ type: 'resource' })
    coming.add(late)
    heard()
    void loading.then(go, stop).finally(over)
  })
}
export function oneAtATime<Result>(run: () => Promise<Result>): () => Promise<Result> {
  let running: Promise<Result> | null = null
  let again = false
  const ask = (): Promise<Result> => {
    if (running) {
      again = true
      return running
    }
    running = run().finally(async () => {
      running = null
      if (!again) return
      again = false
      await ask()
    })
    return running
  }
  return ask
}
export function onePerKey() {
  const last = new Map<string, Promise<void>>()
  return <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const mine = (last.get(key) ?? Promise.resolve()).then(run)
    const over = () => {
      if (last.get(key) === ended) last.delete(key)
    }
    const ended = mine.then(over, over)
    last.set(key, ended)
    return mine
  }
}
export class InOrder {
  private asked = 0
  private heard = 0
  ask(): () => boolean {
    const mine = ++this.asked
    return () => {
      if (mine < this.heard) return false
      this.heard = mine
      return true
    }
  }
  past() {
    this.heard = ++this.asked
  }
}
