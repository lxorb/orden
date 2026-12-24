import { matches, parseSearch, type Who } from '@orden/chats'
import { folded } from '@orden/chats/search'
import type { ChatCache, SearchAsk } from './cache'
import type { ChatEntry, ChatMember, Hit } from './shapes'
import { dayOf } from './view/when'

export const MOST_HITS = 100
const PAGE = 2000
const WIKILINK = /\[\[([^\]|#^]+)/g
function startOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year ?? 1970, (month ?? 1) - 1, date ?? 1).getTime()
}
async function* pages(cache: ChatCache, ask: Omit<SearchAsk, 'limit'>): AsyncGenerator<Hit[]> {
  const read = new Set<string>()
  let { until } = ask
  for (;;) {
    const page = await cache.search({ ...ask, ...(until === undefined ? {} : { until }), limit: PAGE })
    const fresh = page
      .map(({ chat, kept }) => ({ chat, message: kept.message }))
      .filter((one) => !read.has(one.message.id))
    const last = fresh.at(-1)
    if (!last) return
    for (const one of fresh) read.add(one.message.id)
    yield fresh
    if (page.length < PAGE) return
    until = last.message.at + 1
  }
}
export function withMore(held: readonly Hit[], more: readonly Hit[]): Hit[] {
  return [...new Map([...more, ...held].map((one) => [one.message.id, one])).values()]
}
export function chatsAsked(query: string, list: readonly ChatEntry[]): string[] {
  const named = new Set(parseSearch(query, dayOf(Date.now())).in.map(folded))
  return list.filter((one) => !named.size || named.has(folded(one.name ?? ''))).map((one) => one.id)
}
export async function searchCopy(
  cache: ChatCache,
  query: string,
  within: {
    chats: string[]
    list: readonly ChatEntry[]
    me: Who
    myName: string | null
    members: (chat: string) => Promise<ChatMember[]>
  },
): Promise<Hit[]> {
  const { chats, list, me, myName, members } = within
  if (!chats.length) return []
  const asked = parseSearch(query, dayOf(Date.now()))
  const names = new Map(list.map((one) => [one.id, one.name ?? '']))
  const known = new Map<Who, string[]>()
  const met = new Set<string>()
  const hits: Hit[] = []
  for await (const page of pages(cache, {
    chats,
    words: asked.words,
    phrases: asked.phrases,
    has: asked.has,
    reply: asked.isReply,
    ...(asked.since ? { since: startOf(asked.since) } : {}),
    ...(asked.until ? { until: startOf(asked.until) } : {}),
  })) {
    for (const { chat } of page) {
      if (met.has(chat)) continue
      met.add(chat)
      for (const member of await members(chat)) if (member.name) known.set(member.who, [member.name])
    }
    if (myName) known.set(me, [myName])
    const namesOf = (who: Who) => known.get(who) ?? []
    hits.push(...page.filter((one) => matches(asked, { ...one, chat: names.get(one.chat) ?? '', me, namesOf, dayOf })))
    if (hits.length >= MOST_HITS) break
  }
  return hits
}
export async function linksTo(cache: ChatCache, names: readonly string[]): Promise<Hit[]> {
  const wanted = new Set(names.map((name) => name.trim().toLowerCase()).filter(Boolean))
  const hits = new Map<string, Hit>()
  for (const name of wanted) {
    const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    if (!words.length) continue
    for await (const page of pages(cache, { words })) {
      for (const one of page) {
        const linked = [...one.message.body.matchAll(WIKILINK)].some((found) =>
          wanted.has((found[1] ?? '').trim().toLowerCase()),
        )
        if (linked) hits.set(one.message.id, one)
      }
    }
  }
  return [...hits.values()].sort((a, b) => b.message.at - a.message.at)
}
