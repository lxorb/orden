import { syncStore, workspaceView } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { heardElsewhere, isDesktop, spaceHolding, stored, stringList } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'

export const KINDS_KEY = 'orden:hidden-kinds'
export type KindName =
  | 'note'
  | 'canvas'
  | 'pages'
  | 'chat'
  | 'ai'
  | 'terminal'
  | 'remote'
  | 'online'
  | 'explorer'
  | 'pass'
  | 'web'
  | 'private'
export type OrdenApp = typeof __ORDEN_APP__
const WHOLE = __ORDEN_APP__ === 'orden'
const APP_PANELS: readonly string[] = ['tasks', 'chats', 'time']
export function panelHere(panel: string, app: OrdenApp = __ORDEN_APP__): boolean {
  return app === 'orden' || !APP_PANELS.includes(panel)
}
export function todosOn(app: OrdenApp = __ORDEN_APP__): boolean {
  return app === 'orden' || app === 'todo'
}
export function kindsHere(app: OrdenApp = __ORDEN_APP__): KindName[] {
  const web = !viewport.touch
  const here: KindName[] = ['note', 'canvas', 'pages']
  if (app !== 'orden') return here
  if (account.accountToken && chatsIn(workspaceView().activeRoot)) here.push('chat')
  if (__AI__ && web) here.push('ai')
  if (isDesktop) here.push('terminal', 'remote')
  here.push('online')
  if (isDesktop && explorerOn()) here.push('explorer')
  if (passOn()) here.push('pass')
  if (web) here.push('web')
  if (web && isDesktop) here.push('private')
  return here
}
const GATED: readonly KindName[] = ['chat', 'explorer', 'pass']
export function gated(kind: KindName): boolean {
  return GATED.includes(kind)
}
export function chosenOn(kind: KindName, hidden: readonly string[]): boolean {
  return gated(kind) || !hidden.includes(kind)
}
export function shownOf(here: readonly KindName[], hidden: readonly string[]): KindName[] {
  const shown = here.filter((kind) => chosenOn(kind, hidden))
  return shown.length ? shown : here.slice(0, 1)
}
class HiddenKinds {
  hidden = $state<readonly string[]>([])
  get shown(): KindName[] {
    return shownOf(kindsHere(), this.hidden)
  }
  offers(kind: KindName): boolean {
    return this.shown.includes(kind)
  }
  restore() {
    this.hidden = stringList(stored(KINDS_KEY)) ?? []
  }
}
export const hiddenKinds = new HiddenKinds()
heardElsewhere([KINDS_KEY], () => hiddenKinds.restore())
export const EXPERIMENTAL_WORD = 'experimental'
export function experimentalOn(): boolean {
  return hiddenKinds.hidden.includes(EXPERIMENTAL_WORD)
}
function tried(word: string): boolean {
  return experimentalOn() && hiddenKinds.hidden.includes(word)
}
export const EXPLORER_WORD = 'experimental-explorer'
export const PASS_WORD = 'experimental-pass'
export const TIME_WORD = 'experimental-time'
export const BASES_WORD = 'experimental-bases'
export const OPENCODE_WORD = 'experimental-opencode'
class ChatSpaces {
  everywhere = $state(
    typeof window !== 'undefined' && (window as { __ordenChatsEverywhere?: unknown }).__ordenChatsEverywhere === true,
  )
}
export const chatSpaces = new ChatSpaces()
export function chatsInSpace(id: string | null | undefined): boolean {
  if (chatSpaces.everywhere) return true
  return !!id && account.chatSpaces.includes(id)
}
export function chatsIn(path: string | null | undefined): boolean {
  if (chatSpaces.everywhere) return true
  const holder = path ? spaceHolding(workspaceView().spaces, path) : null
  return !!holder && chatsInSpace(syncStore()?.remoteIdFor(holder.root) ?? null)
}
export function chatsOn(app: OrdenApp = __ORDEN_APP__): boolean {
  if (app === 'chat') return true
  return app === 'orden' && (chatSpaces.everywhere || account.chatSpaces.length > 0)
}
export function explorerOn(): boolean {
  return tried(EXPLORER_WORD)
}
const passOnly = typeof document !== 'undefined' && document.documentElement.dataset.only === 'pass'
export function passOn(): boolean {
  return passOnly || (WHOLE && tried(PASS_WORD))
}
export function timeOn(app: OrdenApp = __ORDEN_APP__): boolean {
  return app === 'track' || (app === 'orden' && tried(TIME_WORD))
}
export function basesOn(): boolean {
  return tried(BASES_WORD)
}
export function opencodeOn(): boolean {
  return isDesktop && tried(OPENCODE_WORD)
}
