import type { Logged, Message, Meta, Placed, Poll, Post, Who } from './types'

export interface ChatState {
  readonly messages: Map<string, Message>
  readonly reactions: Map<string, readonly { emoji: string; who: Who }[]>
  meta: Meta
  seq: number
}
export const chatState = (): ChatState => ({
  messages: new Map(),
  reactions: new Map(),
  meta: { topic: '', posting: 'writers', slowmode: 0 },
  seq: 0,
})
export function apply(state: ChatState, event: Logged): Message[] {
  if (event.seq <= state.seq) return []
  state.seq = event.seq
  if (event.kind === 'schedule') return []
  if (event.kind === 'meta') {
    const { topic, posting, slowmode } = event
    state.meta = {
      topic: topic ?? state.meta.topic,
      posting: posting ?? state.meta.posting,
      slowmode: slowmode ?? state.meta.slowmode,
    }
    return []
  }
  if (event.kind === 'post') {
    if (state.messages.has(event.message)) return []
    return kept(state, posted(event), event.parent)
  }
  const was = state.messages.get(event.target)
  if (!was || was.deleted) return []
  switch (event.kind) {
    case 'edit': {
      if (was.author !== event.author) return []
      const history = [...was.history, { body: was.body, at: was.editedAt ?? was.at }]
      return kept(state, { ...was, body: event.body, files: event.files ?? was.files, editedAt: event.at, history })
    }
    case 'delete':
      return kept(state, emptied(was), was.parent)
    case 'react': {
      const { emoji, author: who } = event
      const others = (state.reactions.get(was.id) ?? []).filter((one) => one.emoji !== emoji || one.who !== who)
      const on = event.on ? [...others, { emoji, who }] : others
      state.reactions.set(was.id, on)
      const byEmoji = new Map<string, Who[]>()
      for (const one of on) byEmoji.set(one.emoji, [...(byEmoji.get(one.emoji) ?? []), one.who])
      return kept(state, { ...was, reactions: Object.fromEntries(byEmoji) })
    }
    case 'pin':
      return kept(state, { ...was, pinned: event.on })
    case 'vote': {
      if (!was.poll) return []
      const votes = Object.fromEntries(Object.entries(was.poll.votes).filter(([who]) => who !== event.author))
      const answers = [...event.answers].sort((a, b) => a - b)
      if (takes(was.poll, answers, event.at)) votes[event.author] = answers
      const closes = event.close && event.author === was.author && event.at < (was.poll.ends ?? Infinity)
      return kept(state, { ...was, poll: { ...was.poll, votes, ...(closes ? { ends: event.at } : {}) } })
    }
  }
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
function kept(state: ChatState, message: Message, parent?: string): Message[] {
  state.messages.set(message.id, message)
  const above = parent === undefined ? undefined : state.messages.get(parent)
  if (!above) return [message]
  const replies = [...state.messages.values()].filter((one) => one.parent === above.id && !one.deleted)
  const counted: Message = { ...above, replies: replies.length }
  if (replies.length) counted.lastReplyAt = replies.reduce((last, one) => Math.max(last, one.at), 0)
  else delete counted.lastReplyAt
  state.messages.set(above.id, counted)
  return [message, counted]
}
