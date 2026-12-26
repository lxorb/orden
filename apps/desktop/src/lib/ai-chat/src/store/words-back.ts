import { workspace } from '../../../workspace/src/api'
import { type Listed, threadCopy } from '../chat/threads'
import { aroundMay, chipsMay } from './gather'
import type { Mention } from './mentions'
import type { Queued } from './sends.svelte'
import { takeWaiting, type Waiting } from './waiting'

export const mayBeKept = (words: readonly Waiting[], spaceOf: (chat: string) => string | null): Waiting[] =>
  words.map(({ around, ...one }) => {
    const root = workspace.spaces.find((space) => space.id === spaceOf(one.chat))?.root
    return { ...one, chips: chipsMay(one.chips), ...(around ? { around: aroundMay(around, root) } : {}) }
  })

interface Panel {
  queue: (chat: string, send: Queued) => void
  field: (words: { text: string; chips: readonly Mention[] }) => void
  composed: () => Promise<void>
}
export async function wordsBack(
  heads: readonly Listed[],
  starting: boolean,
  { queue, field, composed }: Panel,
): Promise<{ from: string | undefined; wait: number }> {
  let from: string | undefined
  await workspace.spacesKnown()
  const wait = await takeWaiting(workspace.windowSlot, starting, async (rows) => {
    const chats = await Promise.all(
      heads
        .filter((head) => rows.some((one) => one.chat === head.id))
        .map((head) => threadCopy(head.space, head.id).catch(() => null)),
    )
    await composed()
    const said = new Set(chats.flatMap((one) => one?.turns.map((turn) => turn.draft?.id) ?? []))
    for (const { id, chat, text, chips: held, around, once } of rows.filter((one) => !said.has(one.id)).reverse()) {
      const chips = held.filter((one) => one.kind !== 'tab')
      if (around && heads.some((one) => one.id === chat)) {
        queue(chat, { id, text, chips, around, ...(once ? { once } : {}), at: 'back' })
      } else {
        field({ text, chips })
        from = chat
      }
    }
  })
  return { from, wait }
}
