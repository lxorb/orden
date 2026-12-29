import type { HostEvent, PageId } from './host'

export type PaneIndex = 0 | 1
export type Kind = 'page' | 'note' | 'new'

export interface Tab {
  id: PageId
  kind: Kind
  pane: PaneIndex
  title: string
  icon: string
  url: string
  profile: string
  back: boolean
  forward: boolean
  loading: boolean
  failed: string
  zoom: number
}

export interface State {
  tabs: Tab[]
  shown: Record<PaneIndex, PageId | null>
  active: PaneIndex
  split: number
  side: boolean
  sideWidth: number
  overview: boolean
  full: 'no' | 'window' | 'page'
}

export type Event =
  | { do: 'add'; tab: Pick<Tab, 'id' | 'kind'> & Partial<Tab>; pane?: PaneIndex; after?: PageId; behind?: boolean }
  | { do: 'show'; id: PageId }
  | { do: 'close'; id: PageId }
  | { do: 'move'; id: PageId; pane: PaneIndex; before?: PageId | null }
  | { do: 'go'; id: PageId; url: string }
  | { do: 'zoom'; id: PageId; zoom: number }
  | { do: 'split'; at: number }
  | { do: 'side'; open: boolean }
  | { do: 'sideWidth'; width: number }
  | { do: 'overview'; open: boolean }
  | { do: 'full'; full: State['full'] }
  | HostEvent

export const PRIVATE = 'private'
export const NARROWEST = 280
const SIDE_LEAST = 180
const SIDE_MOST = 420
const ZOOM_LEAST = 0.3
const ZOOM_MOST = 4

export const first: State = {
  tabs: [],
  shown: { 0: null, 1: null },
  active: 0,
  split: 0.5,
  side: true,
  sideWidth: 252,
  overview: false,
  full: 'no',
}

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))
export const tabsOf = (state: State, pane: PaneIndex) => state.tabs.filter((tab) => tab.pane === pane)
export const tabOf = (state: State, id: PageId | null) => state.tabs.find((tab) => tab.id === id) ?? null
export const activeTab = (state: State) => tabOf(state, state.shown[state.active])
export const isSplit = (state: State) => state.tabs.some((tab) => tab.pane === 1)
export const isShown = (state: State, tab: Tab) => state.shown[tab.pane] === tab.id

export function alone(state: State): State {
  if (!isSplit(state)) return state
  const tabs = [...tabsOf(state, 0), ...tabsOf(state, 1)].map((tab) => ({ ...tab, pane: 0 as const }))
  return { ...state, tabs, shown: { 0: state.shown[state.active], 1: null }, active: 0 }
}

function settled(state: State, wanted: PageId | null = null): State {
  let { tabs } = state
  if (!tabs.some((tab) => tab.pane === 0)) tabs = tabs.map((tab) => ({ ...tab, pane: 0 }))
  const wantedTab = tabs.find((tab) => tab.id === wanted)
  const pick = (pane: PaneIndex): PageId | null => {
    if (wantedTab?.pane === pane) return wantedTab.id
    const own = tabs.filter((tab) => tab.pane === pane)
    const before = [state.shown[pane], state.shown[pane === 0 ? 1 : 0]]
    return own.find((tab) => before.includes(tab.id))?.id ?? own.at(-1)?.id ?? null
  }
  const active = wantedTab?.pane ?? (tabs.some((tab) => tab.pane === state.active) ? state.active : 0)
  return {
    ...state,
    tabs,
    shown: { 0: pick(0), 1: pick(1) },
    active,
    full: state.full === 'page' && wanted ? 'no' : state.full,
  }
}

function changed(state: State, id: PageId, change: Partial<Tab>): State {
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)) }
}

function without(state: State, id: PageId): State {
  const gone = tabOf(state, id)
  if (!gone) return state
  const own = tabsOf(state, gone.pane)
  const at = own.indexOf(gone)
  const heir = isShown(state, gone) ? (own[at + 1] ?? own[at - 1]) : null
  const left = { ...state, tabs: state.tabs.filter((tab) => tab !== gone) }
  return settled(left, heir && state.active === gone.pane ? heir.id : null)
}

export function nameOf(url: string): string {
  try {
    const { hostname, pathname } = new URL(url)
    return hostname.replace(/^www\./, '') || pathname
  } catch {
    return url
  }
}

export function next(state: State, event: Event): State {
  if ('do' in event) {
    switch (event.do) {
      case 'add': {
        const tab: Tab = {
          title: '',
          icon: '',
          url: '',
          profile: '',
          back: false,
          forward: false,
          loading: false,
          failed: '',
          zoom: 1,
          pane: event.pane ?? state.active,
          ...event.tab,
        }
        const at = state.tabs.findIndex((one) => one.id === event.after)
        const tabs = at < 0 ? [...state.tabs, tab] : state.tabs.toSpliced(at + 1, 0, tab)
        return settled({ ...state, tabs, overview: event.behind ? state.overview : false }, event.behind ? null : tab.id)
      }
      case 'show':
        return settled({ ...state, overview: false }, event.id)
      case 'close':
        return without(state, event.id)
      case 'move': {
        const tab = tabOf(state, event.id)
        if (!tab || event.before === event.id) return state
        const rest = state.tabs.filter((one) => one !== tab)
        const at = rest.findIndex((one) => one.id === event.before)
        return settled(
          { ...state, tabs: rest.toSpliced(at < 0 ? rest.length : at, 0, { ...tab, pane: event.pane }) },
          event.id,
        )
      }
      case 'go':
        return changed(state, event.id, { kind: 'page', url: event.url, title: nameOf(event.url), failed: '', loading: true })
      case 'zoom':
        return changed(state, event.id, { zoom: clamp(event.zoom, ZOOM_LEAST, ZOOM_MOST) })
      case 'split':
        return { ...state, split: clamp(event.at, 0, 1) }
      case 'side':
        return { ...state, side: event.open }
      case 'sideWidth':
        return { ...state, sideWidth: clamp(event.width, SIDE_LEAST, SIDE_MOST) }
      case 'overview':
        return { ...state, overview: event.open && state.tabs.length > 0, full: event.open ? 'no' : state.full }
      case 'full':
        return { ...state, full: event.full, overview: false }
    }
  }
  switch (event.on) {
    case 'arrive':
      return next(state, {
        do: 'add',
        tab: { ...event.page, kind: 'page', title: event.page.title || nameOf(event.page.url), icon: event.page.icon ?? '' },
      })
    case 'depart':
      return without(state, event.id)
    case 'title':
      return event.title ? changed(state, event.id, { title: event.title }) : state
    case 'icon':
      return changed(state, event.id, { icon: event.icon })
    case 'url':
      return changed(state, event.id, { url: event.url, back: event.back, forward: event.forward, failed: '' })
    case 'loading':
      return changed(state, event.id, { loading: event.loading })
    case 'failed':
      return changed(state, event.id, { failed: event.reason, loading: false })
    case 'focus': {
      const tab = tabOf(state, event.id)
      return tab && isShown(state, tab) ? { ...state, active: tab.pane } : state
    }
    case 'full':
      return { ...state, full: event.full ? 'page' : state.full === 'page' ? 'no' : state.full }
    default:
      return state
  }
}
