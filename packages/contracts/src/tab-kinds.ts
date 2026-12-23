import { lateParts } from './loading'
import type { TabKind } from './shell'

export type MenuMark = [tag: string, attrs: Record<string, string | number | undefined>][]
interface TabMenuRow {
  readonly label: string
  readonly icon?: MenuMark
  readonly dot?: string
  readonly hint?: string | undefined
  readonly checked?: boolean
  readonly disabled?: boolean
  readonly keep?: boolean
  readonly more?: () => Promise<TabMenuEntry[]>
  readonly run: () => void
}
export type TabMenuItem = TabMenuRow & ({ readonly icon: MenuMark } | { readonly dot: string })
export type TabMenuEntry = TabMenuItem | null
export interface TabUsage {
  readonly cpu: number
  readonly memory: number
  readonly gpu?: number
}
export interface TabStream {
  readonly width: number | null
  readonly height: number | null
  readonly fps: number | null
  readonly bitrate: number | null
  readonly rtt: number | null
  readonly encoder: string | null
}
export interface TabFacts {
  readonly host: string | null
  readonly usage: TabUsage | null
  readonly stream: TabStream | null
}
export interface OpenHow {
  readonly activate?: boolean
  readonly preview?: boolean
  readonly beside?: boolean
}
interface TabIcon {
  readonly worn: (tab: string) => string | null
  readonly tint: (tab: string) => string | null
  readonly wear: (tab: string, icon: string | null, colour: string | null) => void
}
export interface TabKindParts {
  readonly open?: (path: string, how: OpenHow) => Promise<void>
  readonly make?: (folder?: string, name?: string) => Promise<void>
  readonly menu?: (tab: string) => TabMenuEntry[]
  readonly facts?: (tab: string) => Promise<TabFacts | null>
  readonly hold?: (tab: string) => (() => void) | null
  readonly rename?: (tab: string, name: string) => Promise<void>
  readonly icon?: TabIcon
}
export const NO_TAB_KIND: TabKindParts = {}
const kinds = lateParts<TabKind, TabKindParts>()
export const registerTabKind = kinds.register
export const tabKindParts = (kind: TabKind): TabKindParts => kinds.now(kind) ?? NO_TAB_KIND
export const tabKindLoaded = async (kind: TabKind): Promise<TabKindParts> => (await kinds.load(kind)) ?? NO_TAB_KIND
