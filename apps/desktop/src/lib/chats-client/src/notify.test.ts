import type { Message, Who } from '@orden/chats'
import { describe, expect, it } from 'vitest'
import type { Notice } from '../../notify/src/api'
import { type Chosen, ChatNotices, lineOf, type NoticeWorld, type Told } from './notify'
import { messageOf } from './test-account'
import { fileNameOf } from '@orden/chats/file-name'

const ME: Who = 'user:me'
const LUCILE: Who = 'user:lucile'
const CHAT = 'c_3f9a0c1e5b7d4f2a8c6e0b1d3f5a7c9e'
const NOW = new Date(2026, 9, 6, 14, 0).getTime()
const message = (seq: number, change: Partial<Message> = {}) =>
  messageOf(seq, { at: NOW, author: LUCILE, body: `message ${seq}`, ...change })
function world(log: Message[], change: Partial<Told> = {}, chosen: Partial<Chosen> = {}) {
  const shown: Notice[] = []
  const unshown: string[] = []
  const replies: object[] = []
  const reads: number[] = []
  let seen = false
  let me: Who | null = ME
  let id: string | null = 'me'
  let refusing: Error | 'account' | null = null
  let during: () => unknown = () => undefined
  const made: NoticeWorld = {
    me: () => me,
    account: () => id,
    chat: () => ({ place: '#thesis', members: 3, notify: null, mutedUntil: null, readSeq: 0, ...change }),
    authorOf: (_chat, id) => Promise.resolve(log.find((one) => one.id === id)?.author ?? null),
    nameOf: (_chat, who) => {
      during()
      return Promise.resolve(who === LUCILE ? 'Lucile' : 'Mia')
    },
    chosen: () => ({
      hours: null,
      dndUntil: null,
      previews: true,
      sound: false,
      ...chosen,
    }),
    active: () => true,
    seen: () => seen,
    now: () => NOW,
    show: (notice) => shown.push(notice),
    unshow: (tag) => unshown.push(tag),
    answer: (_chat, draft) => {
      if (refusing) return refusing === 'account' ? Promise.resolve(false) : Promise.reject(refusing)
      replies.push(draft)
      return Promise.resolve(true)
    },
    read: (_chat, seq) => reads.push(seq),
  }
  const notices = new ChatNotices(made, () => ({
    hidden: 'New message',
    reply: 'Reply',
    send: 'Send',
  }))
  return {
    notices,
    shown,
    unshown,
    answer: () => notices.answered(CHAT, { as: 'me', seq: 1, parent: 'm0' }, 'on it', 'p1'),
    replies,
    reads,
    arrive: (upTo: number) =>
      notices.arrived(
        CHAT,
        log.filter((one) => one.seq <= upTo),
      ),
    look: (on: boolean) => (seen = on),
    meanwhile: (act: () => unknown) => (during = act),
    switchTo: (who: Who | null) => {
      me = who
      id = who ? who.slice(who.indexOf(':') + 1) : null
    },
    refuse: (why: Error | 'account') => (refusing = why),
  }
}
const settled = () => new Promise((done) => setTimeout(done, 0))
describe('ChatNotices', () => {
  it('tells the newest message that arrived, by name, in its chat', async () => {
    const one = world([message(1), message(2, { body: '**Draft** of [chapter 3](x) is up' })])
    one.arrive(2)
    await settled()
    expect(one.shown).toHaveLength(1)
    expect(one.shown[0]).toMatchObject({
      title: 'Lucile',
      body: 'Draft of chapter 3 is up',
      tag: CHAT,
      from: '#thesis',
      silent: true,
    })
  })
  it('tells nothing already read, and never a message twice', async () => {
    const one = world([message(4), message(5)], { readSeq: 4 })
    one.arrive(5)
    one.arrive(5)
    await settled()
    expect(one.shown).toHaveLength(1)
    expect(one.shown[0]?.body).toBe('message 5')
  })
  it('tells nothing for your own message from another device, nor what came before it', async () => {
    const one = world([message(1), message(2, { author: ME })])
    one.arrive(2)
    await settled()
    one.arrive(2)
    await settled()
    expect(one.shown).toHaveLength(0)
  })
  it('tells nothing for a chat in front of the reader', async () => {
    const one = world([message(1)])
    one.look(true)
    one.arrive(1)
    await settled()
    expect(one.shown).toHaveLength(0)
  })
  it('in a chat set to mentions, tells an older message that called the reader', async () => {
    const one = world([message(1, { mentions: [ME], body: '@me look' }), message(2)], {
      notify: 'mentions',
    })
    one.arrive(2)
    await settled()
    expect(one.shown.map((notice) => notice.body)).toEqual(['@me look'])
  })
  it('counts a reply to the reader as calling them', async () => {
    const one = world([message(1, { author: ME }), message(2, { parent: 'm1', body: 'agreed' })], {
      notify: 'mentions',
      readSeq: 1,
    })
    one.arrive(2)
    await settled()
    expect(one.shown.map((notice) => notice.body)).toEqual(['agreed'])
  })
  it('holds back what a mute, Do not disturb and the hours say', async () => {
    const muted = world([message(1)], { mutedUntil: NOW + 1000 })
    const dnd = world([message(1)], {}, { dndUntil: NOW + 1000 })
    const hours = world([message(1)], {}, { hours: { days: [1, 2, 3, 4, 5], from: 540, to: 600 } })
    for (const one of [muted, dnd, hours]) one.arrive(1)
    await settled()
    expect([muted, dnd, hours].map((one) => one.shown.length)).toEqual([0, 0, 0])
  })
  it('says only that something came when previews are off', async () => {
    const one = world([message(1)], {}, { previews: false, sound: true })
    one.arrive(1)
    await settled()
    expect(one.shown[0]).toMatchObject({ title: 'New message', body: '', from: '', silent: false })
  })
  it('says where it leads, and as whom and in which thread it is answered (lxorb/orden-issues#2983)', async () => {
    const one = world([message(1, { parent: 'm0' })])
    one.arrive(1)
    await settled()
    const replied = { as: 'me', seq: 1, parent: 'm0' }
    expect(one.shown[0]?.lead).toEqual({ to: 'chat', chat: CHAT, message: 'm1', replied })
  })
  it('answers in the same place, marks the chat read and takes the notification back', async () => {
    const one = world([message(1, { parent: 'm0' })])
    one.arrive(1)
    await settled()
    expect(await one.answer()).toBe(true)
    expect(one.replies).toEqual([{ body: 'on it', parent: 'm0', account: 'me', message: 'p1' }])
    expect(one.reads).toEqual([1])
    expect(one.unshown).toEqual([CHAT])
  })
  it('takes a notification back once the chat is read past it, and only then', async () => {
    const one = world([message(1), message(2)])
    one.arrive(2)
    await settled()
    one.notices.read(CHAT, 1)
    expect(one.unshown).toEqual([])
    one.notices.read(CHAT, 2)
    expect(one.unshown).toEqual([CHAT])
    one.arrive(2)
    await settled()
    expect(one.shown).toHaveLength(1)
  })
  it('sends a reply as the account the notification was shown for, whoever is signed in now (lxorb/orden-issues#2194)', async () => {
    const one = world([message(1)])
    one.arrive(1)
    await settled()
    one.switchTo('user:other')
    expect(await one.answer()).toBe(true)
    expect(one.replies).toMatchObject([{ body: 'on it', account: 'me' }])
    expect(one.reads).toEqual([])
  })
  it('keeps a reply the account refuses from reading the chat, and lets any other failure through (lxorb/orden-issues#2194)', async () => {
    const one = world([message(1)])
    one.arrive(1)
    await settled()
    one.refuse('account')
    await expect(one.answer()).resolves.toBe(false)
    expect([one.replies, one.reads]).toEqual([[], []])
    one.refuse(new Error('the disk is full'))
    await expect(one.answer()).rejects.toThrow('the disk is full')
  })
  it('takes back every notification of the session that ends, reminders included, and does not tell them again (lxorb/orden-issues#2194)', async () => {
    const one = world([message(1)])
    one.arrive(1)
    await settled()
    one.notices.ring({ title: 'Reminder', body: 'call', tag: 'reminder:r1' })
    one.notices.forget()
    expect([...one.unshown].sort()).toEqual([CHAT, 'reminder:r1'])
    one.arrive(1)
    await settled()
    expect(one.shown).toHaveLength(2)
  })
  it('tells nothing that was read, muted or signed out of while it asked for the name (lxorb/orden-issues#2891)', async () => {
    for (const change of [{ readSeq: 1 }, { mutedUntil: NOW + 1000 }, null]) {
      const told = {}
      const one = world([message(1)], told)
      one.meanwhile(() => (change ? Object.assign(told, change) : one.switchTo('user:other')))
      one.arrive(1)
      await settled()
      expect(one.shown).toEqual([])
    }
  })
  it('tells what an open chat placed, skipping what was deleted', async () => {
    const one = world([])
    one.notices.arrived(CHAT, [message(3), message(4, { deleted: true })])
    await settled()
    expect(one.shown.map((notice) => notice.body)).toEqual(['message 3'])
  })
})
describe('lineOf', () => {
  it('is the first line a reader would read', () => {
    expect(lineOf(message(1, { body: '\n# Plan\nsecond' }))).toBe('Plan')
    expect(lineOf(message(1, { body: '> quoted ~~old~~ `code` ||secret||' }))).toBe('quoted old code secret')
    expect(lineOf(message(1, { body: '- [x] task' }))).toBe('[x] task')
    expect(lineOf(message(1, { body: 'x'.repeat(300) }))).toHaveLength(200)
  })
  it('is the poll or the file where there are no words', () => {
    const poll = { question: 'Lunch?', answers: ['a', 'b'], several: false, votes: {} }
    expect(lineOf(message(1, { body: '', poll }))).toBe('Lunch?')
    const file = { hash: 'h', name: fileNameOf('figure.png'), size: 1, type: 'image/png' }
    expect(lineOf(message(1, { body: '', files: [file] }))).toBe('figure.png')
  })
})
