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
class HiddenKinds {
  private readonly kept = new Kept<readonly string[]>(KINDS_KEY, (saved) => stringList(saved) ?? [], {
    form: UNLESS_EMPTY,
  })
  get hidden(): readonly string[] {
    return this.kept.value
  }
  change(make: (hidden: readonly string[]) => readonly string[]): void {
    this.kept.change(make)
  }
  chosen(kind: KindName): boolean {
    return gated(kind) || !this.hidden.includes(kind)
  }
  get shown(): KindName[] {
    const here = kindsHere()
    const shown = here.filter((kind) => this.chosen(kind))
    return shown.length ? shown : here.slice(0, 1)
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
export function chatsIn(path: string | null | undefined): boolean {
  if (chatSpaces.everywhere) return true
  const holder = path ? spaceHolding(workspaceView().spaces, path) : null
  const id = holder && syncStore()?.spaceIdKept(holder.root)
  return !!id && !!account.chatSpaces?.includes(id)
}
export function chatsMadeHere(app: OrdenApp = __ORDEN_APP__): boolean {
  return app === 'orden' && !!account.me && chatsIn(workspaceView().activeRoot)
}
export function chatsSaid(app: OrdenApp = __ORDEN_APP__): boolean | undefined {
  if (app !== 'orden') return app === 'chat'
  return chatSpaces.everywhere || (account.chatSpaces && account.chatSpaces.length > 0)
}
export function chatsOn(app: OrdenApp = __ORDEN_APP__): boolean {
  return chatsSaid(app) === true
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
