import type { PushQuiet } from '@orden/chats/push'
import { method, wordSaid } from '../../platform/src/api'

export function tellQuiet(quiet: PushQuiet): void {
  const tell = method('pushQuiet')
  if (tell) void wordSaid().then((word) => tell(word, JSON.stringify(quiet)))
}
