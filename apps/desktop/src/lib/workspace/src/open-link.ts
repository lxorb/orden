import { portOf, settingsWindow } from '@orden/contracts'
import type { LinkPress, NoteJump, NoteOpener } from '@orden/editor'
import { howFor, linkAsk, type TabAsk, tabAsk } from './new-tab'
import { viewport } from '../../ui-kit/src/api'
import { log, openableAddress, openExternal } from '../../platform/src/api'
import { isWebAddress } from '@orden/scan/web-address'
import { workspace } from './workspace.svelte'

export type LinkPlace = 'here' | 'behind' | 'system' | 'nowhere'
const MAIN = 0
export const MIDDLE = 1
export function opensLink(press: LinkPress): boolean {
  return press.button === MAIN || press.button === MIDDLE
}
export function webHref(href: string): string | null {
  const address = openableAddress(href)
  return address !== null && isWebAddress(address) ? address : null
}
function holdsPages(): boolean {
  return !viewport.touch
}
export function placeFor(href: string, ask: TabAsk, pages = holdsPages()): LinkPlace {
  if (openableAddress(href) === null) return 'nowhere'
  if (webHref(href) === null || !pages) return 'system'
  return ask === 'behind' ? 'behind' : 'here'
}
export function settingsPane(href: string): 'import' | null {
  return /^orden:\/\/settings\/import\/?$/i.test(href.trim()) ? 'import' : null
}
export async function openOutside(href: string): Promise<void> {
  const opened = await openExternal(href).catch((error: unknown) => {
    log('warn', `link: ${String(error)}`)
    return false
  })
  if (!opened) (await import('./notices.svelte')).gateNote.show('This link can’t be opened')
}
export function followHref(href: string, press: LinkPress): void {
  const pane = settingsPane(href)
  if (pane) {
    settingsWindow().show(pane)
    return
  }
  const ask = tabAsk(press, true)
  if (/^orden:\/\/chat\//i.test(href)) {
    const chats = portOf('chats')
    if (chats.ok) void chats.value.openLink(href, howFor(ask))
    return
  }
  const place = placeFor(href, ask)
  if (place === 'nowhere' || place === 'system') {
    void openOutside(href)
    return
  }
  const page = webHref(href)
  if (page !== null) workspace.openPage(page, ask)
}
export function followNote(jump: NoteJump, press?: LinkPress, from?: string | null): void {
  void workspace.followLink(jump, press ? linkAsk(press) : 'plain', from)
}
export function followNoteFrom(from: string | null): NoteOpener {
  return (jump, press) => followNote(jump, press, from)
}
const PLAIN: LinkPress = { button: MAIN, ctrlKey: false, metaKey: false, shiftKey: false }
export function openHref(href: string): void {
  followHref(href, PLAIN)
}
