import { unawaited, untilLoaded } from '@orden/contracts'
import { takesHanded } from './handed'
import { asRecord, isString, parsed } from './stored'
import { invoke, isMobile, isNative } from './tauri'
import { waited } from './timing'

export interface OrdenSystem {
  insets(): string
  penSide(said: string): boolean
  askForTheFrame(): void
  bars(dark: boolean): void
  handed(said: string): string
  shared(said: string): string
  sharedBytes(said: string, at: number, offset: number, length: number): string
  sharedDone(said: string): void
  widgets(said: string, json: string): void
  dictates(): boolean
  listen(said: string, on: boolean): boolean
  secretRead(said: string, name: string): string | null
  secretWrite(said: string, name: string, secret: string): void
  secretForget(said: string, name: string): void
  reminders(said: string, json: string): void
  presses(said: string): string
  pressTaken(said: string, press: string): void
  ownerCan(said: string): boolean
  ownerCheck(said: string, reason: string): void
  exactAlarms(): boolean
  askExactAlarms(): void
  pushToken(said: string): string
  pushClear(said: string, chat: string): void
  pushClearAll(said: string): void
  pushQuiet(said: string, json: string): void
  pushReads(said: string): string
  pushReadTaken(said: string, read: string): void
  replies(said: string): string
  replyTaken(said: string, id: string): void
  trackState(said: string, json: string): void
  trackAsked(said: string): string
  trackTaken(said: string, press: string): void
  handOut(said: string, name: string, mime: string, base64: string): boolean
  printOut(said: string, html: string, paper: string): boolean
  drawn(): void
}
export function method<K extends keyof OrdenSystem>(name: K): OrdenSystem[K] | undefined {
  const found: unknown = (globalThis as { __ORDEN_SYSTEM__?: unknown }).__ORDEN_SYSTEM__
  if (typeof found !== 'object' || found === null) return undefined
  const held = (found as Partial<OrdenSystem>)[name]
  return typeof held === 'function' ? (held.bind(found) as OrdenSystem[K]) : undefined
}
export const onTheActivity = (): boolean => !!method('insets')
export const handsOut = (): boolean => isMobile || !!method('handOut')
export const printsOut = (): boolean => !!method('printOut')
export function handOutDownloads(): void {
  if (typeof window !== 'undefined' && handsOut())
    void untilLoaded(() => import('./hand-out')).then((one) => one.catchDownloads())
}
let known = ''
let asking: Promise<string> | null = null
let hear: (word: string) => void = () => undefined
const spoken = new Promise<string>((said) => (hear = said))
const PATIENCE = 2000
export function frameWord(): Promise<string> {
  const ask = method('askForTheFrame')
  if (known || !ask) return Promise.resolve(known)
  return (asking ??= asked(ask).finally(() => (asking = null)))
}
function asked(ask: () => void): Promise<string> {
  answer('__ordenFrame', (text: string) => {
    if (text) hear((known = text))
  })
  try {
    ask()
  } catch {
    return Promise.resolve('')
  }
  return Promise.race([spoken, waited(PATIENCE).then(() => '')])
}
export function wordSaid(): Promise<string> {
  unawaited(frameWord())
  return spoken
}
export class NoWord extends Error {
  override readonly name = 'NoWord'
  override readonly message = 'the phone app is still starting; try again in a moment'
}
export async function wordNow(): Promise<string> {
  const said = await frameWord()
  if (!said) throw new NoWord()
  return said
}
export function telling(name: 'widgets' | 'pushQuiet' | 'trackState'): ((state: unknown) => void) | undefined {
  const tell = method(name)
  let last = ''
  return (
    tell &&
    ((state) => {
      const said = JSON.stringify(state)
      if (said === last) return
      last = said
      void wordSaid().then((word) => said === last && tell(word, said))
    })
  )
}
export function answer(name: string, fn: ((text: string) => void) | (() => void) | undefined): void {
  if (typeof window === 'undefined') return
  Object.assign(window, { [name]: fn })
}
export interface Handed {
  command: string
  open: string
  link: string
}
function handedOf(json: string): Handed {
  const held = asRecord(parsed(json))
  const words = (name: keyof Handed) => (isString(held[name]) ? held[name] : undefined)
  return {
    command: words('command') ?? '',
    open: words('open') ?? '',
    link: words('link') ?? '',
  }
}
export function eachHanded(take: (handed: Handed, word: string) => void): () => void {
  const read = method('handed')
  if (!read) return () => undefined
  let gone = false
  const heard = () =>
    void wordSaid().then((word) => {
      if (!gone) take(handedOf(read(word)), word)
    })
  answer('__ordenHanded', heard)
  heard()
  return () => {
    gone = true
    answer('__ordenHanded', undefined)
  }
}
export function heardLinks(take: (link: string) => void): () => void {
  if (!isNative) return () => undefined
  let gone = false
  let stop: () => void = () => undefined
  const next = takesHanded((shown) => invoke('take_startup_uris', { shown }), take)
  const waiting = () => {
    if (!gone) void next()
  }
  void untilLoaded(() => import('../../windows/src/api'))
    .then(({ hearHere }) => hearHere('orden://open-url', waiting))
    .then(
      (unlisten) => {
        if (gone) unlisten()
        else stop = unlisten
      },
      () => undefined,
    )
    .then(waiting)
  return () => {
    gone = true
    stop()
  }
}
