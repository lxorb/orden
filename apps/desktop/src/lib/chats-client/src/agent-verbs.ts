import { may, type Message, type Who } from '@orden/chats'
import { MOST_BODY } from '@orden/chats/limits'
import { chatsText, hitsText, type Listed, messagesText, oneLine, type Reading } from '@orden/chats/agent'
import type { AgentAnswer } from '@orden/contracts'
import { threadSpaceOf } from '../../automation/src/api'
import { chatsCame } from './server'
import { type ChatEntry, OtherAccount } from './shapes'
import type { ChatsStore } from './store.svelte'
import { chatsOn } from '../../gates/src/api'
import { rootedAt } from '../../platform/src/api'
import { protection } from '../../protect/src/api'
import { workspace } from '../../workspace/src/api'
import {
  permitted,
  type Call,
  count,
  done,
  flag,
  inTime,
  maybe,
  need,
  placeFor,
  reachable,
  Refused,
  short,
  text,
  verbsOf,
} from '../../agent-verbs/src/api'

const MOST_READ = 200
const MOST_FOUND = 50
async function chatsStore(): Promise<ChatsStore> {
  if (!chatsOn()) {
    throw new Refused(
      'not_found',
      'chats are turned off; the owner or an admin of a space turns them on in Settings, Space',
    )
  }
  const { chats } = await import('./store.svelte')
  await chatsCame(chats)
  if (!chats.me) throw new Refused('not_found', 'chats need Orden’s account, and nobody is signed in')
  return chats
}
interface Seen {
  entry: ChatEntry
  name: string
  space: string
  account: string | null
}
function seenBy(call: Call, store: ChatsStore): Seen[] {
  const spaces = reachable(call)
  return store.list.flatMap((entry) => {
    const space = rootedAt(spaces, entry.root)
    if (!protection.agentsMay(entry.path ?? entry.root)) return []
    return space && entry.name
      ? [{ entry, name: oneLine(entry.name), space: oneLine(space.name), account: store.accountId }]
      : []
  })
}
function chatFor(call: Call, store: ChatsStore): Seen {
  const named = need(call, 'chat')
  const folded = named.replace(/^#/, '').trim().toLowerCase()
  const seen = seenBy(call, store)
  const byName = seen.filter((one) => one.name.toLowerCase() === folded)
  const home = workspace.spaces.find((one) => one.id === threadSpaceOf(call.caller))?.root
  const front = workspace.activeSpace?.root
  const byId = seen.find((one) => one.entry.id === named)
  if (byId) return byId
  const inHome = byName.filter((one) => one.entry.root === home)
  const inFront = home === undefined ? byName.filter((one) => one.entry.root === front) : []
  const fitting = inHome.length ? inHome : inFront.length ? inFront : byName
  const [found, ...others] = fitting
  if (!found) throw new Refused('not_found', `there is no chat called ${named}: list_chats names them`)
  if (others.length) {
    const ids = fitting.map((one) => `${one.entry.id} in ${one.space}`).join(', ')
    throw new Refused('ambiguous', `${String(fitting.length)} chats are called ${named}: ${ids}. Name one by its id`)
  }
  return found
}
async function readingOf(store: ChatsStore, chats: readonly string[]): Promise<Reading> {
  const names = new Map<Who, string>()
  for (const chat of chats) {
    for (const member of await store.members(chat).catch(() => [])) {
      names.set(member.who, member.name ?? 'Deleted account')
    }
  }
  return { me: store.me, nameOf: (who) => names.get(who) ?? who }
}
export async function listChats(call: Call): Promise<AgentAnswer> {
  const store = await chatsStore()
  const space = maybe(call, 'space')
  const only = space === null ? null : placeFor(call, space).space.name
  const listed: Listed[] = seenBy(call, store)
    .filter((one) => only === null || one.space === only)
    .filter((one) => !flag(call, 'unread') || one.entry.unread > 0 || one.entry.mentions > 0)
    .map(({ entry, name, space: where }) => ({
      id: entry.id,
      name,
      space: where,
      members: entry.members,
      unread: entry.unread,
      mentions: entry.mentions,
      lastAt: entry.lastAt,
    }))
  return done(chatsText(listed))
}
async function seqOf(store: ChatsStore, chat: Seen, message: string): Promise<number> {
  const [found] = await store.history(chat.entry.id, { around: message, limit: 1 })
  if (!found) throw new Refused('not_found', `#${chat.name} has no message ${message}`)
  return found.seq
}
export async function readChat(call: Call): Promise<AgentAnswer> {
  const store = await chatsStore()
  const chat = chatFor(call, store)
  const limit = count(call, 'limit', 50, MOST_READ)
  const parent = maybe(call, 'replies_of')
  const around = maybe(call, 'around')
  const before = maybe(call, 'before')
  const after = maybe(call, 'after')
  const id = chat.entry.id
  let messages: Message[]
  if (around !== null) {
    messages = await store.history(id, { around, limit })
    if (!messages.length) throw new Refused('not_found', `#${chat.name} has no message ${around}`)
  } else {
    messages = await store.history(id, {
      limit,
      ...(parent !== null ? { parent } : {}),
      ...(before !== null ? { before: await seqOf(store, chat, before) } : {}),
      ...(after !== null ? { after: await seqOf(store, chat, after) } : {}),
    })
  }
  return done(messagesText(chat.name, messages, await readingOf(store, [id])))
}
export async function searchChats(call: Call): Promise<AgentAnswer> {
  const store = await chatsStore()
  const query = short('query', need(call, 'query'))
  const seen = new Map(seenBy(call, store).map((one) => [one.entry.id, one.name]))
  const found = await store.search(query)
  if (!found) throw new Refused('failed', 'the server could not be reached')
  const hits = found
    .flatMap((hit) => {
      const name = seen.get(hit.chat)
      return name === undefined ? [] : [{ chat: name, id: hit.chat, message: hit.message }]
    })
    .slice(0, count(call, 'limit', 20, MOST_FOUND))
  const reading = await readingOf(store, [...new Set(hits.map((one) => one.id))])
  return done(hitsText(hits, reading))
}
function mayPost(chat: Seen): void {
  if (!may(chat.entry.role, 'post', chat.entry.meta.posting)) {
    throw new Refused('read_only', `the reader may only read #${chat.name}`)
  }
}
async function writing(call: Call, most = Infinity) {
  const store = await chatsStore()
  const chat = chatFor(call, store)
  const words = text(call, 'text') ?? ''
  if (!words.trim()) throw new Refused('bad_arguments', 'say text')
  if (words.length > most) {
    throw new Refused('bad_arguments', `a message is at most ${most} characters: put the rest in a note and link it`)
  }
  mayPost(chat)
  return { store, chat, words }
}
async function permittedIn(call: Call, chat: Seen, summary: string): Promise<void> {
  if (chat.entry.members > 1) await permitted(call, 'publishing', summary, `chat:${chat.entry.id}`)
  else inTime(call, 'it was sent')
}
function viaOf(call: Call): { via: { agent: string } } | Record<string, never> {
  const agent = call.caller.agent
  return agent ? { via: { agent: agent.name } } : {}
}
export async function draftMessage(call: Call): Promise<AgentAnswer> {
  const { store, chat, words } = await writing(call)
  const parent = maybe(call, 'reply_to') ?? undefined
  if (parent) await seqOf(store, chat, parent)
  inTime(call, 'it was drafted')
  store.drafts.offer(chat.entry.id, words, parent ? { parent } : {})
  if (chat.entry.path) {
    await import('./view/host-here')
    const { openChat } = await import('./view/open')
    openChat(chat.entry.path, { activate: false })
  }
  return done(`Drafted in #${chat.name}. The reader sends it.`)
}
export async function postMessage(call: Call): Promise<AgentAnswer> {
  const { store, chat, words } = await writing(call, MOST_BODY)
  const parent = maybe(call, 'reply_to')
  const quote = maybe(call, 'quote')
  await permittedIn(call, chat, `#${chat.name}: ${words}`)
  const id = await store.post(chat.entry.id, {
    body: words,
    account: chat.account,
    ...(parent !== null ? { parent } : {}),
    ...(quote !== null ? { quote } : {}),
    ...viaOf(call),
  })
  return done(`Posted in #${chat.name} as ${id}.`)
}
export async function react(call: Call): Promise<AgentAnswer> {
  const store = await chatsStore()
  const chat = chatFor(call, store)
  const message = need(call, 'message')
  const emoji = need(call, 'emoji')
  const on = call.args.on == null ? true : flag(call, 'on')
  mayPost(chat)
  await seqOf(store, chat, message)
  await permittedIn(call, chat, `#${chat.name}: ${emoji} ${on ? '+' : '-'}`)
  const act = { kind: 'react', target: message, emoji, on } as const
  if (!(await store.write(chat.entry.id, act, chat.account))) throw new OtherAccount()
  return done(`${on ? 'Reacted' : 'Took back'} ${emoji} on ${message} in #${chat.name}.`)
}
export const chatVerbs = verbsOf({
  list_chats: listChats,
  read_chat: readChat,
  search_chats: searchChats,
  draft_message: draftMessage,
  post_message: postMessage,
  react,
})
