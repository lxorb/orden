import { chatLinkOf } from '@orden/chats/links'
import { chatPushLinkOf } from '@orden/chats/push'
import { KeptText, openExternal } from '../../platform/src/api'
import { closeOnBack } from '../../ui-kit/src/api'

export const WIDE = 600
const LIST_LEAST = 280
const LIST_MOST = 400
const LIST_SHARE = 0.36
interface Listed {
  id: string
  space: string
}
interface Counted extends Listed {
  members?: number
}
export type Place = 'activity' | 'saved'
export function listWidth(width: number): number {
  return Math.round(Math.min(LIST_MOST, Math.max(LIST_LEAST, width * LIST_SHARE)))
}
export function spaceGroups<One extends { shared: boolean }>(spaces: readonly One[]): [One[], One[]] {
  return [spaces.filter((one) => !one.shared), spaces.filter((one) => one.shared)]
}
export class ChatNav {
  private readonly last = new KeptText('orden:chat-space', (text) => text)
  space = $state<string | null>(this.last.now)
  chat = $state<string | null>(null)
  message = $state.raw<{ readonly id: string } | null>(null)
  place = $state<Place | null>(null)
  beside = $state(false)
  private asked = ''
  get deep(): boolean {
    return this.chat !== null
  }
  show(space: string): void {
    this.asked = ''
    this.enter(space)
  }
  private enter(space: string): void {
    if (space === this.space) return
    this.space = space
    this.place = null
    this.chat = null
    this.message = null
    this.last.change(() => space)
  }
  settle(spaces: readonly string[]): void {
    if (this.space !== null && spaces.includes(this.space)) return
    const first = spaces[0]
    if (first !== undefined) this.enter(first)
  }
  open(chat: string, space: string | null = null, message?: string): void {
    if (space !== null) this.show(space)
    this.chat = chat
    this.message = message ? { id: message } : null
    this.asked = ''
  }
  back(): boolean {
    this.asked = ''
    if (this.chat === null) return false
    this.chat = null
    this.message = null
    return true
  }
  closesOnBack(signed: boolean) {
    return closeOnBack(signed && this.deep, () => void this.back())
  }
  home(): void {
    this.place = null
    this.back()
  }
  follow(href: string, chats: readonly Listed[]): boolean {
    const link = chatPushLinkOf(href) ?? chatLinkOf(href)
    if (!link) return false
    const held = chats.find((one) => one.id === link.chat)
    if (held) this.open(held.id, held.space, link.message)
    return held !== undefined
  }
  ask(href: string, chats: readonly Listed[]): void {
    if (href) this.asked = href
    this.follow(this.asked, chats)
  }
}
export function hostFor<Remote>(
  nav: ChatNav,
  chats: () => readonly Listed[],
  writes: (space: string) => boolean = () => false,
  remote: Remote | null = null,
) {
  return {
    spaceId: () => nav.space,
    makesIn: () => (nav.space !== null && writes(nav.space) ? nav.space : null),
    showChats: () => nav.home(),
    remote,
    here: <T extends Counted>(listed: readonly T[]): T[] =>
      listed.filter((one) => one.space === nav.space || one.members === 0),
    opens: () => true,
    isOpen: (entry: Listed) => entry.id === nav.chat,
    openEntry: (entry: Counted, message?: string) =>
      nav.open(entry.id, entry.members === 0 ? null : entry.space, message),
    followHref: (href: string) => {
      if (nav.follow(href, chats())) return
      void openExternal(href).catch(() => undefined)
    },
    back: { shown: () => !nav.beside && nav.deep, go: () => void nav.back() },
  }
}
