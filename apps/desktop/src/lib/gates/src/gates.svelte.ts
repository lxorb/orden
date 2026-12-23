import { syncStore, workspaceView } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { isDesktop, Kept, spaceHolding, stringList, UNLESS_EMPTY } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'

export const KINDS_KEY = 'orden:hidden-kinds'
export type KindName =
  'note' | 'canvas' | 'pages' | 'terminal' | 'remote' | 'online' | 'explorer' | 'pass' | 'web' | 'private'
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
  if (isDesktop) here.push('terminal', 'remote')
  here.push('online')
  if (isDesktop && explorerOn()) here.push('explorer')
  if (passOn()) here.push('pass')
  if (web) here.push('web')
  if (web && isDesktop) here.push('private')
  return here
}
const GATED: readonly KindName[] = ['explorer', 'pass']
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
  private readonly kept = new Kept<readonly string[]>(
    KINDS_KEY,
    (saved) => stringList(saved) ?? [],
    undefined,
    0,
    UNLESS_EMPTY,
  )
  get hidden(): readonly string[] {
    return this.kept.value
  }
  change(make: (hidden: readonly string[]) => readonly string[]): void {
    this.kept.change(make)
  }
  get shown(): KindName[] {
    return shownOf(kindsHere(), this.hidden)
  }
  offers(kind: KindName): boolean {
    return this.shown.includes(kind)
  }
  restore() {
    this.kept.reread()
  }
}
export const hiddenKinds = new HiddenKinds()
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
export function chatsMadeHere(app: OrdenApp = __ORDEN_APP__): boolean {
  return app === 'orden' && !!account.me && chatsIn(workspaceView().activeRoot)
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
