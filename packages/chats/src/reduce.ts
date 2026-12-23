import type { Event, Logged, Message, Meta, Placed, Poll, Post } from './types'

export interface Kept {
  message: Message
  upto: number
}
export interface ChatState {
  readonly rows: Map<string, Kept>
  meta: Meta
}
export const chatState = (rows: readonly Kept[] = []): ChatState => ({
  rows: new Map(rows.map((one) => [one.message.id, one])),
  meta: { topic: '', posting: 'writers', slowmode: 0 },
})
export function apply(state: ChatState, event: Logged): Message[] {
  if (event.kind === 'schedule') return []
  if (event.kind === 'meta') {
    state.meta = metaWith(state.meta, event)
    return []
  }
  if (event.kind === 'post') {
    if (state.rows.has(event.message)) return []
    return [put(state, event, posted(event)), ...counted(state, event, event.parent)]
  }
  const was = before(state, event, event.target)
  if (!was || was.deleted) return []
  switch (event.kind) {
    case 'edit': {
      if (was.author !== event.author) return []
      const history = [...was.history, { body: was.body, at: was.editedAt ?? was.at }]
      const { body, files = was.files, at: editedAt } = event
      return [put(state, event, { ...was, body, files, editedAt, history })]
    }
    case 'delete':
      return [put(state, event, emptied(was)), ...counted(state, event, was.parent)]
    case 'react': {
      const reactions = new Map(Object.entries(was.reactions))
      const people = (reactions.get(event.emoji) ?? []).filter((who) => who !== event.author)
      if (event.on) people.push(event.author)
      if (people.length) reactions.set(event.emoji, people)
      else reactions.delete(event.emoji)
      return [put(state, event, { ...was, reactions: Object.fromEntries(reactions) })]
    }
    case 'pin':
      return [put(state, event, { ...was, pinned: event.on })]
    case 'vote': {
      if (!was.poll) return []
      const votes = Object.fromEntries(Object.entries(was.poll.votes).filter(([who]) => who !== event.author))
      const answers = [...event.answers].sort((a, b) => a - b)
      if (takes(was.poll, answers, event.at)) votes[event.author] = answers
      const closes = event.close && event.author === was.author && event.at < (was.poll.ends ?? Infinity)
      const poll = { ...was.poll, votes, ...(closes ? { ends: event.at } : {}) }
      return [put(state, event, { ...was, poll })]
    }
  }
}
export function metaWith(meta: Meta, event: Extract<Event, { kind: 'meta' }>): Meta {
  const { topic = meta.topic, posting = meta.posting, slowmode = meta.slowmode } = event
  return { topic, posting, slowmode }
}
function before(state: ChatState, event: Logged, id: string): Message | undefined {
  const row = state.rows.get(id)
  return row && row.upto < event.seq ? row.message : undefined
}
function put(state: ChatState, event: Logged, message: Message): Message {
  state.rows.set(message.id, { message, upto: event.seq })
  return message
}
function counted(state: ChatState, event: Logged, parent: string | undefined): Message[] {
  const above = parent === undefined ? undefined : before(state, event, parent)
  if (!above) return []
  if (event.kind === 'post') {
    const lastReplyAt = Math.max(above.lastReplyAt ?? event.at, event.at)
    return [put(state, event, { ...above, replies: above.replies + 1, lastReplyAt })]
  }
  const left: Message = { ...above, replies: Math.max(0, above.replies - 1) }
  delete left.lastReplyAt
  for (const { message } of state.rows.values()) {
    if (message.parent === above.id && !message.deleted)
      left.lastReplyAt = Math.max(left.lastReplyAt ?? message.at, message.at)
  }
  return [put(state, event, left)]
}
function posted(post: Post & Placed): Message {
  const { message: id, seq, at, author, body, poll, parent, quote, preview, via } = post
  return {
    ...{ id, seq, at, author, body, alsoToChat: post.alsoToChat === true },
    ...{ files: post.files ?? [], mentions: post.mentions ?? [], reactions: {}, pinned: false, history: [] },
    ...{ deleted: false, replies: 0 },
    ...(parent === undefined ? {} : { parent }),
    ...(quote === undefined ? {} : { quote }),
    ...(preview ? { preview } : {}),
    ...(via ? { via } : {}),
    ...(poll ? { poll: { ...poll, votes: {} } } : {}),
  }
}
function emptied({ id, seq, at, author, alsoToChat, replies, parent, lastReplyAt }: Message): Message {
  return {
    ...{ id, seq, at, author, body: '', alsoToChat, files: [], mentions: [], reactions: {}, pinned: false },
    ...{ history: [], deleted: true, replies },
    ...(parent === undefined ? {} : { parent }),
    ...(lastReplyAt === undefined ? {} : { lastReplyAt }),
  }
}
function takes(poll: Poll, answers: readonly number[], at: number): boolean {
  return (
    answers.length > 0 &&
    (poll.several || answers.length === 1) &&
    new Set(answers).size === answers.length &&
    answers.every((one) => Number.isInteger(one) && one >= 0 && one < poll.answers.length) &&
    at <= (poll.ends ?? Infinity)
  )
}
