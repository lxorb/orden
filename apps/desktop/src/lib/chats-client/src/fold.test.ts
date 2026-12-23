import { apply, chatState, type Event, type Kept, type Logged, type Message, type Who } from '@orden/chats'
import { expect, test } from 'vitest'
import { foldAll, keepsRow, type Rows } from './fold'
import { random } from './test-account'

const PEOPLE: Who[] = ['user:ana', 'user:ben', 'guest:cy']
const EMOJI = ['👍', '❤️', '👀']
function logOf(seed: number, length: number): Logged[] {
  const next = random(seed)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T
  const live = new Map<string, { author: Who; poll: boolean }>()
  const log: Logged[] = []
  for (let seq = 1; seq <= length; seq++) {
    const author = pick(PEOPLE)
    const at = seq * 1000
    const ids = [...live.keys()]
    const roll = next()
    let event: Event
    if (ids.length === 0 || roll < 0.3) {
      const message = `m${String(seq)}`
      const parent = ids.length && next() < 0.4 ? pick(ids) : undefined
      const poll = next() < 0.15
      event = {
        kind: 'post',
        id: `e${String(seq)}`,
        message,
        body: `words ${String(seq)}`,
        ...(parent ? { parent, ...(next() < 0.3 ? { alsoToChat: true } : {}) } : {}),
        ...(poll ? { poll: { question: 'q', answers: ['a', 'b', 'c'], several: next() < 0.5 } } : {}),
      }
      live.set(message, { author, poll })
    } else {
      const target = pick(ids)
      const about = live.get(target)
      const id = `e${String(seq)}`
      if (roll < 0.45) {
        event = { kind: 'edit', id, target, body: `edited ${String(seq)}` }
      } else if (roll < 0.55) {
        event = { kind: 'delete', id, target }
        live.delete(target)
      } else if (roll < 0.8) {
        event = { kind: 'react', id, target, emoji: pick(EMOJI), on: next() < 0.75 }
      } else if (roll < 0.88) {
        event = { kind: 'pin', id, target, on: next() < 0.6 }
      } else if (about?.poll) {
        const answers = next() < 0.2 ? [] : [pick([0, 1, 2])]
        event = { kind: 'vote', id, target, answers, ...(next() < 0.15 ? { close: true as const } : {}) }
      } else {
        event = { kind: 'meta', id, topic: `topic ${String(seq)}` }
      }
      if (event.kind === 'edit' && about) {
        log.push({ ...event, seq, at, author: about.author })
        continue
      }
    }
    log.push({ ...event, seq, at, author })
  }
  return log
}
function reduced(log: readonly Logged[]): Message[] {
  const state = chatState()
  for (const event of log) apply(state, event)
  return [...state.rows.values()].map((one) => one.message).filter(keepsRow)
}
class Store implements Rows {
  readonly rows = new Map<string, Kept>()
  seq = 0
  messages(ids: readonly string[]): Promise<Kept[]> {
    return Promise.resolve(ids.flatMap((id) => this.rows.get(id) ?? []))
  }
  replies(parent: string): Promise<Kept[]> {
    return Promise.resolve([...this.rows.values()].filter((one) => one.message.parent === parent))
  }
  async fold(events: readonly Logged[]): Promise<void> {
    const { kept, gone, seq } = await foldAll(events, this, this.seq)
    this.seq = seq
    for (const [id, one] of kept) this.rows.set(id, one)
    for (const id of gone) this.rows.delete(id)
  }
}
const inOrder = (messages: readonly Message[]) =>
  messages.map((one) => ({ ...one, reactions: Object.entries(one.reactions) })).sort((a, b) => a.seq - b.seq)
test('a copy of the messages as they stood, and what came since in pages of any size, some said twice, is the whole log', async () => {
  for (let seed = 1; seed <= 200; seed++) {
    const log = logOf(seed, 120)
    const next = random(seed * 31)
    const cut = seed % 2 ? 0 : 1 + Math.floor(next() * 100)
    const store = new Store()
    for (const message of reduced(log.slice(0, cut))) store.rows.set(message.id, { message, upto: cut })
    store.seq = Math.max(0, cut - 5)
    for (let at = store.seq; at < log.length;) {
      const page = log.slice(at, at + 1 + Math.floor(next() * 30))
      await store.fold(page)
      if (next() < 0.3) await store.fold(page)
      at += page.length
    }
    const messages = [...store.rows.values()].map((one) => one.message)
    expect(inOrder(messages), `seed ${String(seed)}`).toEqual(inOrder(reduced(log)))
  }
})
