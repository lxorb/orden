import { CHAT_EXTENSION, type Event, type Message, matches, parseSearch, type Who } from '@orden/chats'
import { LONGEST_SEARCH } from '@orden/chats/limits'
import { folded } from '@orden/chats/search'
import { messageOf, newChatOf, postEventsOf } from '@orden/chats/wire'
import { type Context, Hono } from 'hono'
import {
  A_DAY,
  askHub,
  guestIsIn,
  IN_WORDS,
  inRounds,
  isHash,
  newId,
  now,
  objectBody,
  personOf,
  within,
  wordsOf,
  NO_SUCH_SPACE,
  type App,
  type Env,
  type Whoever,
  under,
} from '../../../sync-server/src/api'
import {
  MOST_MEMBERS,
  reseat,
  roomForAnItem,
  roomForItem,
  roomForMember,
  TOO_MANY_ITEMS,
  allows,
  MOST_ITEMS,
  reachedSpace,
  refusal,
  fileAnswer,
  NO_SUCH_FILE,
  deviceOf,
  ONLY_THOSE_WHO_MANAGE,
} from '../../../sync-server-engine/src/api'
import { askChat, asking, CHAT_AWAY, chatsMoved, NO_SUCH_CHAT, NOT_THAT } from './ask'
import { categoriesFor, changeCategory, dropCategory, fileChat, makeCategory, writable } from './categories'
import type { Candidates } from './log'
import { turnChats } from './turned'
import { INVALID, RATE } from './placing'
import { askingOf, blockedBy, hubIdOf, peopleIn, reachChat, type Reached } from './reach'
import { reminders } from './reminders'
import { safety } from './safety'

const NOT_ITS_SPACE = 'this chat was shared with you, not its space'
const MOST_HITS = 100
export const chats = new Hono<App>()
function passed(answer: Response | null): Response {
  return answer ?? Response.json({ error: CHAT_AWAY }, { status: 503, headers: { 'retry-after': '1' } })
}
const LISTED = `with me as (select ?1 as user_id, ?2 as email, ?3 as guest_id),
held as (
  select sp.id as space_id, '' as item, 'owner' as role
    from me join spaces sp on sp.user_id = me.user_id and sp.deleted = 0 and sp.chats = 1
  union all
  select m.space_id, m.item, m.role
    from me join space_members m on m.email = me.email
    join spaces sp on sp.id = m.space_id and sp.deleted = 0 and sp.chats = 1
  union all
  select g.space_id, g.item, g.role
    from me join guest_members g on g.guest_id = me.guest_id and ${guestIsIn('g')}
    join spaces sp on sp.id = g.space_id and sp.deleted = 0 and sp.chats = 1
),
found as (
  select ch.id as id, h.role as role from held h cross join chats ch on ch.space_id = h.space_id
   where h.item = ''
  union all
  select ch.id, h.role from held h
    cross join chats ch on ch.space_id = h.space_id and ${under('h.space_id', 'h.item', 'ch.file_id')}
    cross join notes f on f.id = ch.file_id and f.deleted = 0
   where h.item <> ''
)
select ch.id as id, ch.space_id as space,
       max(case got.role when 'owner' then 3 when 'write' then 2 else 1 end) as rank,
       (select count(*) from (
          select sp.user_id from spaces sp where sp.id = ch.space_id
          union select u.id from space_members m join users u on u.email = m.email
           where m.space_id = ch.space_id and (m.item = '' or ${under('m.space_id', 'm.item', 'ch.file_id')})
          union select g.guest_id from guest_members g
           where g.space_id = ch.space_id and (g.item = '' or ${under('g.space_id', 'g.item', 'ch.file_id')})
             and ${guestIsIn('g')})) as members,
       ch.last_seq as lastSeq, ch.last_at as lastAt, ch.last_by as lastBy,
       ch.topic as topic, ch.posting as posting, ch.slowmode as slowmode,
       coalesce(r.read_seq, 0) as readSeq, coalesce(r.mentions, 0) as mentions,
       r.notify as notify, r.muted_until as mutedUntil,
       pointer.id as file, pointer.path as path, ch.category_id as category, ch.place as place
  from found got cross join chats ch on ch.id = got.id
  left join notes pointer on pointer.id = ch.file_id and pointer.space_id = ch.space_id and pointer.deleted = 0
  left join chat_reads r on r.chat_id = ch.id
                        and r.who = (select coalesce(user_id, guest_id) from me)
 where ch.ended_at is null and (?4 is null or ch.space_id = ?4)
   -- Its pointer in Recently deleted: the chat is not listed while it is there, and is
   -- again once it is put back (#375). Still reached by id, so a pointer restored opens
   -- the chat as it was.
   and not exists (select 1 from notes n where n.id = ch.file_id and n.deleted = 1)
 group by ch.id
 order by coalesce(ch.last_at, ch.created_at) desc
 limit ?5`
interface ListedRow {
  id: string
  space: string
  rank: number
  members: number
  lastSeq: number
  lastAt: number | null
  lastBy: string | null
  topic: string
  posting: string
  slowmode: number
  readSeq: number
  mentions: number
  notify: string | null
  mutedUntil: number | null
  file: string | null
  path: string | null
  category: string | null
  place: number | null
}
const ROLES = ['read', 'read', 'write', 'owner'] as const
function nameIn(path: string | null): string | null {
  if (!path) return null
  const name = path.slice(path.lastIndexOf('/') + 1)
  return name.toLowerCase().endsWith(CHAT_EXTENSION) ? name.slice(0, -CHAT_EXTENSION.length) : name
}
function rowOf({ rank, path, topic, posting, slowmode, ...row }: ListedRow) {
  return {
    ...row,
    role: ROLES[rank] ?? 'read',
    name: nameIn(path),
    meta: { topic, posting: posting === 'owner' ? 'owner' : 'writers', slowmode },
  }
}
export async function listed(env: Env, who: Whoever, space: string | null, most: number | null = 2000) {
  const { results } = await env.DB.prepare(LISTED)
    .bind(...askingOf(who), space, most ?? -1)
    .all<ListedRow>()
  return results.map(rowOf)
}
chats.get('/', async (context) => {
  const space = context.req.query('space') ?? null
  const who = context.get('who')
  const [rows, blocked] = await Promise.all([
    listed(context.env, who, space),
    blockedBy(context.env, who.kind === 'user' ? { id: who.user.id, guest: false } : null),
  ])
  const named = rows.flatMap((one) => (one.category ? [one.category] : []))
  const categories = await categoriesFor(context.env, askingOf(who), space, named)
  return context.json({ chats: rows, categories, blocked: [...blocked] })
})
chats.put('/spaces/:space', turnChats)
chats.post('/categories', makeCategory)
chats.patch('/categories/:category', changeCategory)
chats.delete('/categories/:category', dropCategory)
chats.post('/', async (context) => {
  const env = context.env
  const asked = newChatOf(await objectBody(context))
  if (!asked) return context.json({ error: NOT_THAT }, 400)
  const { space, refused } = await writable(context, asked.space)
  if (refused) return refused
  const chat = `c_${newId().replaceAll('-', '')}`
  await env.DB.prepare(
    `insert into chats (id, space_id, created_at, category_id)
     values (?1, ?2, ?3, (select id from chat_categories where id = ?4 and space_id = ?2))`,
  )
    .bind(chat, space.id, now(), asked.category ?? null)
    .run()
  return context.json({ v: 1, chat }, 201)
})
chats.delete('/:chat', async (context) => {
  const env = context.env
  const who = context.get('who')
  const chat = context.req.param('chat')
  const held = await env.DB.prepare('select space_id, ended_at from chats where id = ?')
    .bind(chat)
    .first<{ space_id: string; ended_at: number | null }>()
  if (!held) return context.json({ error: NO_SUCH_CHAT }, 404)
  const space = await reachedSpace(env, who, held.space_id)
  if (!space) {
    const shared = await reachChat(env, who, chat)
    return shared ? context.json({ error: NOT_ITS_SPACE }, 403) : context.json({ error: NO_SUCH_CHAT }, 404)
  }
  if (!allows(space.role, 'write')) return context.json({ error: refusal('write') }, 403)
  if (held.ended_at !== null) return context.body(null, 204)
  const ended = await env.DB.prepare('update chats set ended_at = ? where id = ? and ended_at is null')
    .bind(now(), chat)
    .run()
  if (ended.meta.changes) {
    const members = await membersOf(env, chat)
    await Promise.all(members.map((one) => askHub(env, hubIdOf(one.who), 'chats')))
  }
  return context.body(null, 204)
})
function inChat(answer: (context: Context<App>, reached: Reached) => Promise<Response>) {
  return async (context: Context<App>): Promise<Response> => {
    const reached = await reachChat(context.env, context.get('who'), context.req.param('chat') ?? '')
    return reached ? await answer(context, reached) : context.json({ error: NO_SUCH_CHAT }, 404)
  }
}
const handedOn = (ask: 'events' | 'state' | 'scheduled') =>
  inChat(async (context, reached) =>
    passed(await askChat(context.env, reached.chat, ask, asking(reached), { url: context.req.url })),
  )
const patchChat = inChat(async (context, reached) => {
  const env = context.env
  const sent = await objectBody(context)
  if (!sent) return context.json({ error: NOT_THAT }, 400)
  if (sent.category !== undefined) return await fileChat(context, { id: reached.chat, space: reached.space }, sent)
  if (typeof sent.space === 'string') {
    const source = await reachedSpace(env, context.get('who'), reached.space)
    if (!source || !allows(source.role, 'write')) return context.json({ error: NOT_ITS_SPACE }, 403)
    const { space: target, refused } = await writable(context, sent.space)
    if (refused) return refused
    if (source.role !== 'owner' && target.user_id !== source.user_id) {
      return context.json({ error: refusal('owner') }, 403)
    }
    await chatsMoved(env, reached.chat, target.id)
    return context.json({ space: target.id })
  }
  const meta: Event = { kind: 'meta', id: `m_${newId().replaceAll('-', '')}` }
  for (const key of ['topic', 'posting', 'slowmode'] as const) {
    if (sent[key] !== undefined) Object.assign(meta, { [key]: sent[key] })
  }
  const checked = postEventsOf({ events: [meta] })
  if (!checked) return context.json({ error: NOT_THAT }, 400)
  const answer = await askChat(env, reached.chat, 'send', asking(reached, await deviceOf(context)), {
    body: JSON.stringify(checked),
  })
  if (!answer) return passed(null)
  const { results } = await answer.json<{ results: { refused?: string }[] }>()
  const refused = results[0]?.refused
  return refused ? context.json({ error: refused }, 403) : context.json({ ok: true })
})
chats.patch('/:chat', patchChat)
chats.get('/:chat/events', handedOn('events'))
chats.get('/:chat/state', handedOn('state'))
chats.get('/:chat/scheduled', handedOn('scheduled'))
const postEvents = inChat(async (context, reached) => {
  const sent = postEventsOf(await objectBody(context))
  if (!sent) return context.json({ error: INVALID }, 400)
  if (!(await within(context.env, 'chat-events', reached.id))) return context.json({ error: RATE }, 429)
  return passed(
    await askChat(context.env, reached.chat, 'send', asking(reached, await deviceOf(context)), {
      body: JSON.stringify(sent),
    }),
  )
})
chats.post('/:chat/events', postEvents)
const markRead = inChat(async (context, reached) => {
  const sent = await objectBody(context)
  const seq = sent?.seq
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) {
    return context.json({ error: NOT_THAT }, 400)
  }
  return passed(
    await askChat(context.env, reached.chat, 'read', asking(reached), {
      body: JSON.stringify({ seq, back: sent?.back === true }),
    }),
  )
})
chats.post('/:chat/read', markRead)
const NOTIFY = new Set(['all', 'mentions', 'nothing'])
const keepMine = inChat(async (context, reached) => {
  const sent = await objectBody(context)
  const notify = sent?.notify
  const until = sent?.mutedUntil
  const notifyOk = notify === undefined || notify === null || (typeof notify === 'string' && NOTIFY.has(notify))
  const untilOk = until === undefined || until === null || (typeof until === 'number' && Number.isSafeInteger(until))
  if (!sent || !notifyOk || !untilOk) return context.json({ error: NOT_THAT }, 400)
  const row = await context.env.DB.prepare(
    `insert into chat_reads (chat_id, who, notify, muted_until) values (?1, ?2, ?3, ?4)
     on conflict(chat_id, who) do update set
       notify = case when ?5 then excluded.notify else chat_reads.notify end,
       muted_until = case when ?6 then excluded.muted_until else chat_reads.muted_until end
     returning notify, muted_until`,
  )
    .bind(
      reached.chat,
      reached.id,
      typeof notify === 'string' ? notify : null,
      typeof until === 'number' ? until : null,
      notify === undefined ? 0 : 1,
      until === undefined ? 0 : 1,
    )
    .first<{ notify: string | null; muted_until: number | null }>()
  await askHub(context.env, reached.id, 'chats')
  return context.json({ notify: row?.notify ?? null, mutedUntil: row?.muted_until ?? null })
})
chats.put('/:chat/me', keepMine)
const MEMBERS = `${peopleIn('ch.id = ?1')}
select p.id as id, p.guest as guest, max(p.rank) as rank,
       case when p.guest = 1 then (select name from guests where id = p.id)
            else (select name from users where id = p.id) end as name
  from people p group by p.id, p.guest order by rank desc, name
  limit 500`
interface Member {
  who: Who
  name: string | null
  role: (typeof ROLES)[number]
}
export async function membersOf(env: Env, chat: string): Promise<Member[]> {
  const { results } = await env.DB.prepare(MEMBERS)
    .bind(chat)
    .all<{ id: string; guest: number; rank: number; name: string | null }>()
  return results.map((one) => ({
    who: one.guest === 1 ? `guest:${one.id}` : `user:${one.id}`,
    name: one.name,
    role: ROLES[one.rank] ?? 'read',
  }))
}
chats.get(
  '/:chat/members',
  inChat(async (context, reached) => context.json({ members: await membersOf(context.env, reached.chat) })),
)
const MISSING = `${peopleIn('ch.id = ?1 and ch.ended_at is null')}
select distinct u.id as id, u.email as email, u.name as name
  from people p join users u on u.id = p.id and p.guest = 0
 where u.id <> (select user_id from spaces where id = ?2)
   and not exists (select 1 from space_members m where m.space_id = ?2 and m.email = u.email
                     and (m.item = '' or ${under('?2', 'm.item', '?3')}))
 order by u.name limit 200`
async function droppedNote(
  env: Env,
  who: Whoever,
  space: unknown,
  note: unknown,
): Promise<{ space: string; note: string; manages: boolean } | null> {
  if (typeof space !== 'string' || typeof note !== 'string') return null
  const reached = await reachedSpace(env, who, space)
  if (!reached) return null
  const found = await env.DB.prepare('select id from notes where id = ? and space_id = ? and deleted = 0')
    .bind(note, space)
    .first<{ id: string }>()
  return found ? { space, note, manages: reached.manages } : null
}
const whoMissesNote = inChat(async (context, reached) => {
  const env = context.env
  const dropped = await droppedNote(env, context.get('who'), context.req.query('space'), context.req.query('note'))
  if (!dropped) return context.json({ error: NO_SUCH_SPACE }, 404)
  const { results } = await env.DB.prepare(MISSING)
    .bind(reached.chat, dropped.space, dropped.note)
    .all<{ id: string; name: string | null }>()
  return context.json({
    missing: results.map((one) => ({ who: `user:${one.id}`, name: one.name })),
    share: dropped.manages,
  })
})
chats.get('/:chat/note', whoMissesNote)
const shareNote = inChat(async (context, reached) => {
  const env = context.env
  const sent = await objectBody(context)
  const dropped = await droppedNote(env, context.get('who'), sent?.space, sent?.note)
  if (!dropped) return context.json({ error: NO_SUCH_SPACE }, 404)
  if (!dropped.manages) return context.json({ error: ONLY_THOSE_WHO_MANAGE }, 403)
  context.set('changed', dropped.space)
  if (!(await roomForAnItem(env, dropped.space, dropped.note))) {
    return context.json({ error: TOO_MANY_ITEMS }, 409)
  }
  const { results } = await env.DB.prepare(MISSING)
    .bind(reached.chat, dropped.space, dropped.note)
    .all<{ email: string }>()
  const at = now()
  let shared = 0
  for (const one of results) {
    const add = env.DB.prepare(
      `insert into space_members (space_id, email, item, role, joined_at, created_at)
       select ?1, ?2, ?3, 'read', ?4, ?4
        where ${roomForMember('?1', '?2', '?3', '?5')} and ${roomForItem('?1', '?3', '?6')}
       on conflict(space_id, email, item) do nothing`,
    ).bind(dropped.space, one.email, dropped.note, at, MOST_MEMBERS, MOST_ITEMS)
    if ((await reseat(env, 'space_members', [dropped.space, dropped.note, one.email], [add])).wrote) shared += 1
  }
  if (!shared && results.length && !(await roomForAnItem(env, dropped.space, dropped.note))) {
    return context.json({ error: TOO_MANY_ITEMS }, 409)
  }
  return context.json({ shared })
})
chats.post('/:chat/note', shareNote)
function dayIn(zone: string | undefined): (at: number) => string {
  let format: Intl.DateTimeFormat
  try {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: zone ?? 'UTC' })
  } catch {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' })
  }
  return (at) => format.format(new Date(at))
}
interface Searchable extends Reached {
  name: string
}
export async function searched(
  env: Env,
  who: Whoever,
  words: (name: 'q' | 'zone' | 'today') => string | undefined,
  picked: readonly Searchable[],
): Promise<{ chat: string; message: Message }[]> {
  const dayOf = dayIn(words('zone'))
  const said = words('q') ?? ''
  if (said.length > LONGEST_SEARCH) return []
  const asked = parseSearch(said, words('today') ?? dayOf(Date.now()))
  const me = personOf(who)
  const wanted = {
    words: [...asked.words, ...asked.phrases],
    pinned: asked.has.includes('pin'),
    mentions: asked.mentions.length > 0,
    replies: asked.isReply,
    since: asked.since === undefined ? 0 : Date.parse(asked.since) - A_DAY,
    until: asked.until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(asked.until) + A_DAY,
  }
  const from = new Set(asked.from.map(folded))
  const inChats = new Set(asked.in.map(folded))
  const namesPeople = [...asked.from, ...asked.mentions].some((name) => name.toLowerCase() !== 'me')
  const chosen = picked.filter((one) => !inChats.size || inChats.has(folded(one.name)))
  const found = await inRounds(chosen, async (reached) => {
    const id = reached.chat
    const members = namesPeople ? await membersOf(env, id) : []
    const names = new Map(members.map((one) => [one.who, one.name ?? '']))
    const namesOf = (person: Who) => [names.get(person) ?? ''].filter(Boolean)
    const named = [...names].filter(([, name]) => from.has(folded(name))).map(([person]) => person)
    const authors = from.size ? [...named, ...(from.has('me') ? [me] : [])] : null
    const hits: { chat: string; message: Message }[] = []
    let before: number | undefined = Number.MAX_SAFE_INTEGER
    while (before !== undefined && hits.length < MOST_HITS) {
      const body = JSON.stringify({ ...wanted, authors, before } satisfies Candidates)
      const answer: Response | null = await askChat(env, id, 'search', asking(reached), { body })
      if (!answer?.ok) break
      const { messages, next } = await answer.json<{ messages: unknown[]; next?: number }>()
      for (const message of messages.flatMap((one) => messageOf(one) ?? [])) {
        if (matches(asked, { message, chat: reached.name, me, namesOf, dayOf })) hits.push({ chat: id, message })
      }
      before = next
    }
    return hits.slice(0, MOST_HITS)
  })
  return found
    .flat()
    .sort((a, b) => b.message.at - a.message.at)
    .slice(0, MOST_HITS)
}
async function chatName(env: Env, chat: string): Promise<string> {
  const row = await env.DB.prepare(
    'select f.path as path from chats ch join notes f on f.id = ch.file_id where ch.id = ?',
  )
    .bind(chat)
    .first<{ path: string }>()
  return nameIn(row?.path ?? null) ?? ''
}
export async function searchable(env: Env, who: Whoever): Promise<Searchable[]> {
  const asker = who.kind === 'user' ? { id: who.user.id, guest: false } : { id: who.guest.id, guest: true }
  const rows = await listed(env, who, null)
  return rows.map(({ id, space, role, name }) => ({ ...asker, chat: id, space, role, name: name ?? '' }))
}
chats.on(IN_WORDS, '/search', async (context) => {
  const who = context.get('who')
  const picked = await searchable(context.env, who)
  return context.json({ hits: await searched(context.env, who, await wordsOf(context), picked) })
})
const searchOne = inChat(async (context, reached) => {
  const picked = [{ ...reached, name: await chatName(context.env, reached.chat) }]
  const hits = await searched(context.env, context.get('who'), await wordsOf(context), picked)
  return context.json({ hits: hits.map((one) => one.message) })
})
chats.on(IN_WORDS, '/:chat/search', searchOne)
const chatFile = inChat(async (context, reached) => {
  const env = context.env
  const hash = (context.req.param('hash') ?? '').toLowerCase()
  const named =
    isHash(hash) &&
    (await env.DB.prepare('select 1 as yes from chat_files where chat_id = ? and hash = ?')
      .bind(reached.chat, hash)
      .first())
  return (named ? await fileAnswer(context, hash) : null) ?? context.json({ error: NO_SUCH_FILE }, 404)
})
chats.get('/:chat/files/:hash', chatFile)
chats.route('/', safety)
chats.route('/', reminders)
