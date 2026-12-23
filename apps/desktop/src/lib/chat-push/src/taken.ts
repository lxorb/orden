import { isChatId } from '@orden/chats'
import { account } from '../../accounts/src/api'
import { isNumber, isRecord, method, parsed, whenBack, wordSaid } from '../../platform/src/api'

export interface Taken {
  chat: string
  seq: number
}
export function takenOf(json: string): Taken[] {
  const said = parsed(json)
  return (Array.isArray(said) ? said : []).flatMap((one: unknown): Taken[] => {
    if (!isRecord(one)) return []
    const { chat, seq } = one
    return isChatId(chat) && isNumber(seq) && Number.isSafeInteger(seq) && seq >= 0 ? [{ chat, seq }] : []
  })
}
export function watchTaken(mark: (chat: string, seq: number) => void): void {
  const read = method('pushTaken')
  if (!read) return
  const take = () =>
    void wordSaid().then((word) => {
      for (const one of takenOf(read(word))) mark(one.chat, one.seq)
    })
  take()
  whenBack(take)
}
export function clearPushed(chat: string): void {
  const clear = method('pushClear')
  if (clear) void wordSaid().then((word) => clear(word, chat))
}
export function clearWhenLeaving(): void {
  account.forgetWithSession(() => {
    const clear = method('pushClearAll')
    if (clear) void wordSaid().then(clear)
  })
}
