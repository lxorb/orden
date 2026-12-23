import { matches, parseSearch, type Who } from '@orden/chats'
import type { ChatCache } from './cache'
import type { ChatEntry, ChatMember, Hit } from './shapes'
import { dayOf } from './view/when'

const WIKILINK = /\[\[([^\]|#^]+)/g
function startOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year ?? 1970, (month ?? 1) - 1, date ?? 1).getTime()
}
export async function searchCopy(
  cache: ChatCache,
  query: string,
  within: {
    chat: string | undefined
    list: readonly ChatEntry[]
    me: Who
    myName: string | null
    members: (chat: string) => Promise<ChatMember[]>
  },
): Promise<Hit[]> {
  const { chat, list, me, myName, members } = within
  const asked = parseSearch(query, dayOf(Date.now()))
  const named = new Set(asked.in.map((name) => name.toLowerCase()))
  const inChats = list.filter((one) => named.has((one.name ?? '').toLowerCase())).map((one) => one.id)
  if (named.size && !inChats.length) return []
  const found = await cache.search({
    chats: chat ? [chat] : inChats,
    words: asked.words,
    phrases: asked.phrases,
    has: asked.has,
    reply: asked.isReply,
    ...(asked.since ? { since: startOf(asked.since) } : {}),
    ...(asked.until ? { until: startOf(asked.until) } : {}),
    limit: 2000,
  })
  const names = new Map(list.map((one) => [one.id, one.name ?? '']))
  const known = new Map<Who, string[]>()
  for (const id of new Set(found.map((one) => one.chat))) {
    for (const member of await members(id)) if (member.name) known.set(member.who, [member.name])
  }
  if (myName) known.set(me, [myName])
  return found
    .map((one) => ({ chat: one.chat, message: one.kept.message }))
    .filter(({ chat: id, message }) =>
      matches(asked, { message, chat: names.get(id) ?? '', me, namesOf: (who) => known.get(who) ?? [], dayOf }),
    )
}
export async function linksTo(cache: ChatCache, names: readonly string[]): Promise<Hit[]> {
  const wanted = new Set(names.map((name) => name.trim().toLowerCase()).filter(Boolean))
  const hits = new Map<string, Hit>()
  for (const name of wanted) {
    const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    if (!words.length) continue
    for (const { chat, kept } of await cache.search({ words, limit: 500 })) {
      const linked = [...kept.message.body.matchAll(WIKILINK)].some((found) =>
        wanted.has((found[1] ?? '').trim().toLowerCase()),
      )
      if (linked) hits.set(kept.message.id, { chat, message: kept.message })
    }
  }
  return [...hits.values()].sort((a, b) => b.message.at - a.message.at)
}
