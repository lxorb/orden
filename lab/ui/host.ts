export type PageId = string
export type WindowId = string
export type AskId = string

export interface Key {
  key: string
  mod?: boolean
  shift?: boolean
  alt?: boolean
}

export interface Page {
  id: PageId
  url: string
  profile: string
  title?: string
  icon?: string
}

export type Act =
  | { do: 'back' | 'forward' | 'reload' | 'stop' | 'focus' }
  | { do: 'cut' | 'copy' | 'paste' | 'selectAll' | 'inspect' }
  | { do: 'go'; url: string }
  | { do: 'save'; url: string }
  | { do: 'find'; text: string; back?: boolean }
  | { do: 'findEnd' }
  | { do: 'zoom'; factor: number }

export interface Menu {
  x: number
  y: number
  link?: string
  image?: string
  selection?: string
  editable?: boolean
}

export interface Download {
  key: string
  name: string
  received: number
  total: number
  state: 'going' | 'done' | 'failed'
}

export type Ask =
  | { kind: 'alert' | 'confirm' | 'leave'; text: string }
  | { kind: 'prompt'; text: string; value: string }
  | { kind: 'permission'; origin: string; wants: string }

export type HostEvent =
  | { on: 'arrive'; page: Page }
  | { on: 'depart'; id: PageId }
  | { on: 'title'; id: PageId; title: string }
  | { on: 'icon'; id: PageId; icon: string }
  | { on: 'url'; id: PageId; url: string; back: boolean; forward: boolean }
  | { on: 'loading'; id: PageId; loading: boolean }
  | { on: 'failed'; id: PageId; reason: string }
  | { on: 'focus'; id: PageId }
  | { on: 'key'; key: Key }
  | { on: 'open'; id: PageId; url: string }
  | { on: 'menu'; id: PageId; menu: Menu }
  | { on: 'ask'; id: PageId; ask: AskId; what: Ask }
  | { on: 'found'; id: PageId; at: number; of: number }
  | { on: 'full'; id: PageId; full: boolean }
  | { on: 'download'; id: PageId; download: Download }

export interface Info {
  name: string
  engine: string
  patches: string[]
  samples: string
  check: string | null
  window: WindowId
  first: boolean
}

export interface Host {
  start(hear: (event: HostEvent) => void): Promise<Info>
  create(id: PageId, url: string, profile: string): void
  mount(id: PageId, element: HTMLElement): void
  close(id: PageId): void
  act(id: PageId, act: Act): void
  answer(ask: AskId, yes: boolean, value?: string): void
  claim(keys: Key[]): void
  toWindow(id: PageId, window: WindowId | null): Promise<boolean>
  newWindow(): void
  fullWindow(full: boolean): void
  windows(): Promise<{ id: WindowId; title: string }[]>
  stats(): Promise<{ processes: number; memory: number } | null>
}
