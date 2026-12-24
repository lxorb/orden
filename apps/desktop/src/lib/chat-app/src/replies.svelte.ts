import { unawaited } from '@orden/contracts'
import { MOST_BODY } from '@orden/chats/limits'
import { chatPushLinkOf } from '@orden/chats/push'
import { untrack } from 'svelte'
import { account } from '../../accounts/src/api'
import { frameWord, isRecord, isString, log, method, parsed, wordSaid } from '../../platform/src/api'

interface Reply {
  body: string
  account: string | null
  message: string
  parent?: string
}
export interface Answering {
  readonly ready: boolean
  readonly accountId: string | null
  post(chat: string, draft: Reply): Promise<unknown>
  answer(chat: string, draft: Reply): Promise<boolean>
}
type Holds = (to: NonNullable<ReturnType<typeof chatPushLinkOf>>, words: string, id: string) => Promise<boolean>
function waits(error: unknown): false {
  log('warn', `chats: a reply waits on the phone: ${String(error)}`)
  return false
}
async function eachReply(holds: Holds): Promise<void> {
  const [read, taken] = [method('replies'), method('replyTaken')]
  if (!read || !taken) return
  unawaited(frameWord())
  const said = await wordSaid()
  const replies = parsed(read(said))
  for (const one of Array.isArray(replies) ? replies : []) {
    if (!isRecord(one) || !isString(one.id) || !isString(one.link) || !isString(one.words)) continue
    const to = chatPushLinkOf(one.link)
    if (to && (await holds(to, one.words.trim(), one.id).catch(waits))) taken(said, one.id)
  }
}
export function watchReplies(chats: Answering): { take: () => void; stop: () => void } {
  let turn: Promise<unknown> = Promise.resolve()
  const next = (holds: Holds) => {
    turn = turn.then(() => eachReply(holds)).catch(waits)
  }
  const take = () =>
    next(async ({ chat, as = chats.accountId, parent }, body, message) => {
      if (!chats.ready || as !== chats.accountId) return false
      const draft = { body, account: as, message, ...(parent ? { parent } : {}) }
      if (body.length <= MOST_BODY) await chats.post(chat, draft)
      else await chats.answer(chat, draft).catch(waits)
      return true
    })
  account.forgetWithSession((how, user) => {
    if (how === 'deleted') next(({ as = user }) => Promise.resolve(as === user))
  })
  const stop = $effect.root(() => {
    $effect(() => {
      if (chats.ready) untrack(take)
    })
  })
  return { take, stop }
}
