import { host, type MembersWidth } from './host'
import { isString, Kept } from '../../../platform/src/api'

const KEY = 'orden:chat-members'
const MOST = 200
class MembersOpen {
  private readonly kept = new Kept(KEY, (saved) => (Array.isArray(saved) ? saved.filter(isString) : []))
  get width(): MembersWidth {
    return host().membersWidth()
  }
  shown(chat: string): boolean {
    return this.kept.value.includes(chat)
  }
  set(chat: string, open: boolean): void {
    this.kept.change((chats) => {
      const rest = chats.filter((one) => one !== chat)
      return open ? [...rest, chat].slice(-MOST) : rest
    })
  }
  toggle(chat: string): void {
    this.set(chat, !this.shown(chat))
  }
}
export const membersOpen = new MembersOpen()
