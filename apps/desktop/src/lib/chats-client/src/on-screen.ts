import { account } from '../../accounts/src/api'
import { unshow } from '../../notify/src/api'

const looking = new Map<string, number>()
export function onScreen(chat: string): () => void {
  looking.set(chat, (looking.get(chat) ?? 0) + 1)
  unshow(chat)
  return () => {
    const left = (looking.get(chat) ?? 1) - 1
    if (left > 0) looking.set(chat, left)
    else looking.delete(chat)
  }
}
export const attending = () => document.visibilityState === 'visible' && document.hasFocus() && account.here !== 'away'
export const inFront = (chat: string) => (looking.get(chat) ?? 0) > 0 && attending()
