import type { Kept, Who } from '@orden/chats'
import { chatRowOf, eventOf, isWho, messageOf, REFUSALS } from '@orden/chats/wire'
import type { ChatsAskIn, ChatsChangeIn } from '../../crate/src/api'
import { oweTogether } from '../../held-database/src/api'
import { isRecord, isString, invoke, log } from '../../platform/src/api'
import {
  type CacheChange,
  type CachedChat,
  type ChatCache,
  type DraftRow,
  hasColumn,
  isMain,
  type OwedRow,
  type RowChange,
  type SearchAsk,
  type WindowAsk,
} from './cache'
import { filesLeft, filesTaken } from './kept-cache'

type Row = Record<string, unknown>
const num = (value: unknown): number => (typeof value === 'number' ? value : 0)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')
function parsed(text: unknown): unknown {
  if (typeof text !== 'string') return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
function keptOf(row: Row): Kept | null {
  const message = messageOf(parsed(row.json))
  return message && { message, upto: num(row.upto) }
}
function marksOf({ message, upto }: Kept) {
  const r = Object.entries(message.reactions).flatMap(([emoji, people]) => people.map((who) => [emoji, who, upto]))
  return { r, v: Object.keys(message.poll?.votes ?? {}).map((who) => [who, upto]) }
}
function chatOf(row: Row, stood: readonly Who[]): CachedChat {
  const older = row.oldest
  const held = parsed(row.row)
  return {
    id: str(row.id),
    seq: num(row.seq),
    older: typeof older === 'number' ? older : null,
    complete: row.complete === 1,
    row: chatRowOf(held),
    under: isRecord(held) && Array.isArray(held.under) ? held.under.filter(isWho) : stood,
  }
}
function outboxOf(row: Row): OwedRow | null {
  const held = parsed(row.event)
  const event = isRecord(held) && held.kind === 'row' ? (held as unknown as RowChange) : eventOf(held)
  if (!event) return null
  const refused = REFUSALS.find((one) => one === row.refused) ?? null
  return {
    id: str(row.id),
    chat: str(row.chat),
    event,
    madeAt: num(row.made_at),
    tries: num(row.tries),
    refused,
    holds: isRecord(held) && Array.isArray(held.holds) ? held.holds.filter(isString) : [],
  }
}
function wired(change: CacheChange): ChatsChangeIn {
  switch (change.t) {
    case 'chat': {
      const { older, row, under, ...chat } = change.chat
      const readSeq = row?.readSeq ?? 0
      return {
        t: 'chat',
        ...chat,
        space: row?.space ?? '',
        readSeq,
        oldest: older,
        row: JSON.stringify({ ...row, under }),
      }
    }
    case 'message': {
      const { message, upto } = change.kept
      return {
        t: 'message',
        chat: change.chat,
        id: message.id,
        seq: message.seq,
        at: message.at,
        author: message.author,
        parent: message.parent ?? null,
        main: isMain(message),
        deleted: message.deleted,
        body: message.body,
        has: hasColumn(message),
        upto,
        json: JSON.stringify(message),
        marks: JSON.stringify(marksOf(change.kept)),
      }
    }
    case 'queue': {
      const { holds, event, ...row } = change.row
      return { t: 'queue', ...row, event: JSON.stringify({ ...event, holds }) }
    }
    case 'draft':
      return { t: 'draft', ...change.draft }
    case 'unqueue':
      return { t: 'unqueue', id: change.id }
    case 'unmessage':
    case 'mark':
    case 'undraft':
    case 'forget':
      return change
  }
}
const underWay = new Map<string, Promise<void>>()
async function written(account: string, changes: readonly CacheChange[]): Promise<void> {
  const left = filesLeft(account, changes)
  if (left.length) await oweTogether(left)
  await invoke('chat_store_write', { account, changes: changes.map(wired) })
  const taken = filesTaken(account, changes)
  if (!taken.length) return
  await oweTogether(taken).catch((error: unknown) =>
    log('warn', `chats: the files of a waiting message are not marked as its own: ${String(error)}`),
  )
}
export function nativeCache(account: string): ChatCache {
  const read = async (ask: ChatsAskIn): Promise<unknown> => {
    const answers = await invoke('chat_store_read', { account, asks: [ask] })
    return Array.isArray(answers) ? answers[0] : null
  }
  const rows = async (ask: ChatsAskIn): Promise<Row[]> => {
    const answer = await read(ask)
    return Array.isArray(answer) ? answer.filter(isRecord) : []
  }
  const kept = (list: Row[]) => list.flatMap((row) => keptOf(row) ?? [])
  return {
    chats: async (stood) => (await rows({ t: 'chats' })).map((row) => chatOf(row, stood)),
    window: async (ask: WindowAsk) => kept(await rows({ t: 'window', ...ask })),
    messages: async (chat, ids) => kept(await rows({ t: 'messages', chat, ids })),
    search: async (ask: SearchAsk) =>
      (await rows({ t: 'search', ...ask })).flatMap((row) => {
        const one = keptOf(row)
        return one ? [{ chat: str(row.chat), kept: one }] : []
      }),
    unread: async (chat, after, me) => num(await read({ t: 'unread', chat, after, me })),
    outbox: async () => (await rows({ t: 'outbox' })).flatMap((row) => outboxOf(row) ?? []),
    drafts: async () =>
      (await rows({ t: 'drafts' })).map((row): DraftRow => ({
        chat: str(row.chat),
        text: str(row.text),
        at: num(row.at),
      })),
    write: (changes) => {
      const done = changes.length ? written(account, changes) : Promise.resolve()
      underWay.set(
        account,
        Promise.allSettled([underWay.get(account), done]).then(() => undefined),
      )
      return done
    },
  }
}
export const nativeAccounts = (): Promise<string[]> => invoke('chat_store_accounts')
export async function forgetNative(account: string, all: boolean): Promise<void> {
  await underWay.get(account)
  await invoke('chat_store_forget', { account, all })
}
