import { unawaited } from '@orden/contracts'
import { takesHanded } from './handed'
import { isRecord, isString, parsed } from './stored'
import { isMobile, isNative } from './tauri'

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
  remindersTaken(said: string): string
  ownerCan(said: string): boolean
  ownerCheck(said: string, reason: string): void
  exactAlarms(): boolean
  askExactAlarms(): void
  pushToken(said: string): string
  pushClear(said: string, chat: string): void
  pushClearAll(said: string): void
  pushQuiet(said: string, json: string): void
  pushTaken(said: string): string
  replies(said: string): string
  replyTaken(said: string, id: string): void
  trackState(said: string, json: string): void
  trackTaken(said: string): string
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
  if (typeof window !== 'undefined' && handsOut()) void import('./hand-out').then((one) => one.catchDownloads())
}
let word: Promise<string> | undefined
let known: string | undefined
let heard: (word: string) => void = () => undefined
const spoken = new Promise<string>((said) => (heard = said))
const PATIENCE = 2000
export function frameWord(): Promise<string> {
  if (known) return Promise.resolve(known)
  if (word) return word
  const ask = method('askForTheFrame')
  if (!ask) return Promise.resolve('')
  const asking = new Promise<string>((said) => {
    const timer = setTimeout(() => said(''), PATIENCE)
    answer('__ordenFrame', (text: string) => {
      if (!text) return
      known = text
      heard(text)
      clearTimeout(timer)
      said(text)
    })
    try {
      ask()
    } catch {
      clearTimeout(timer)
      said('')
    }
  })
  word = asking
  void asking.then(() => {
    if (word === asking) word = undefined
  })
  return asking
}
export function wordSaid(): Promise<string> {
  unawaited(frameWord())
  return spoken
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
export class NoWord extends Error {
  override readonly name = 'NoWord'
  override readonly message = 'the phone app is still starting; try again in a moment'
}
export function answer(name: string, fn: ((text: string) => void) | (() => void) | undefined): void {
  if (typeof window === 'undefined') return
  Object.assign(window, { [name]: fn })
}
export interface Handed {
  command: string
  open: string
  tick: string
  tickOccurrence: string | undefined
  link: string
}
function handedOf(json: string): Handed {
  const said = parsed(json)
  const held = isRecord(said) ? said : {}
  const words = (name: keyof Handed) => (isString(held[name]) ? held[name] : undefined)
  return {
    command: words('command') ?? '',
    open: words('open') ?? '',
    tick: words('tick') ?? '',
    tickOccurrence: words('tickOccurrence'),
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
  const each = (links: readonly string[]) => {
    if (!gone) for (const link of links) take(link)
  }
  void takesHanded('uris', (link) => each([String(link)]))()
  void import('@tauri-apps/api/window')
    .then(({ getCurrentWindow }) =>
      getCurrentWindow().listen<string[]>('orden://open-url', (event) => each(event.payload)),
    )
    .then(
      (unlisten) => {
        if (gone) unlisten()
        else stop = unlisten
      },
      () => undefined,
    )
  return () => {
    gone = true
    stop()
  }
}
