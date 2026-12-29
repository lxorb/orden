import type { Act, HostEvent, Info, Key, PageId, Page, WindowId } from '../../ui/host.ts'

export interface Place {
  id: PageId
  x: number
  y: number
  width: number
  height: number
  scale: number
  radius: number
  under: boolean
}

export type Input =
  | { type: 'mouseMove' | 'mouseDown' | 'mouseUp'; x: number; y: number; button: 'left' | 'middle' | 'right'; clickCount: number; modifiers: string[] }
  | { type: 'mouseWheel'; x: number; y: number; deltaX: number; deltaY: number; modifiers: string[] }

export interface Calls {
  start: () => { info: Info; pages: Page[] }
  toWindow: (id: PageId, window: WindowId | null) => boolean
  token: (id: PageId) => string
  windows: () => { id: WindowId; title: string }[]
  stats: () => { processes: number; memory: number }
}

export interface Words {
  create: (id: PageId, url: string, profile: string) => void
  close: (id: PageId) => void
  act: (id: PageId, act: Act) => void
  answer: (ask: string, yes: boolean, value?: string) => void
  claim: (keys: Key[]) => void
  newWindow: () => void
  fullWindow: (full: boolean) => void
  focused: (id: PageId | null) => void
  place: (places: Place[]) => void
  input: (id: PageId, input: Input) => void
  ground: (colour: string) => void
}

export interface Bridge {
  call<K extends keyof Calls>(name: K, ...said: Parameters<Calls[K]>): Promise<ReturnType<Calls[K]>>
  tell<K extends keyof Words>(name: K, ...said: Parameters<Words[K]>): void
  hear(listen: (event: HostEvent) => void): void
  cursor(listen: (id: PageId, cursor: string) => void): void
}
