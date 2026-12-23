import type { Message } from '@orden/chats'
import { isNumber, isRecord, isString } from '../../../platform/src/api'
import { KeptByAccount } from '../kept-by-account'
import type { ChatEntry } from '../shapes'
import { firstLine } from './body'
import { onlyHere } from './here'
import { host } from './host'
import { store } from './source.svelte'

interface SavedMessage {
  chat: string
  message: string
  author: Message['author']
  line: string
  at: number
}
function read(said: unknown): SavedMessage[] {
  if (!Array.isArray(said)) return []
  return said.flatMap((one: unknown) =>
    isRecord(one) &&
    isString(one.chat) &&
    !host().retired(one.chat) &&
    isString(one.message) &&
    isString(one.author) &&
    isString(one.line) &&
    isNumber(one.at)
      ? [
          {
            chat: one.chat,
            message: one.message,
            author: one.author as Message['author'],
            line: one.line,
            at: one.at,
          },
        ]
      : [],
  )
}
class Saved {
  private readonly kept = new KeptByAccount('orden:chats-saved', read, [])
  get list(): SavedMessage[] {
    return this.kept.value
  }
  has(chat: string, message: string): boolean {
    return this.list.some((one) => one.chat === chat && one.message === message)
  }
  toggle(chat: string, message: Message): void {
    const { id, author, body, at } = message
    const without = (list: SavedMessage[]) => list.filter((one) => !(one.chat === chat && one.message === id))
    const taken = this.has(chat, id)
    this.kept.change((list) =>
      taken ? without(list) : [{ chat, message: id, author, line: firstLine(body), at }, ...without(list)],
    )
  }
}
export const saved = new Saved()
export const savedIn = (here: readonly ChatEntry[]): SavedMessage[] =>
  onlyHere(saved.list, here).filter((one) => !store().blocked.includes(one.author))
