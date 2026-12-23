import { isChatId } from '@orden/chats'
import { account } from '../../accounts/src/api'
import { isNumber, isRecord, method, parsed, wordSaid } from '../../platform/src/api'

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
