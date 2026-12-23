import type { Event, FileRef, Post, Who } from '@orden/chats'
import { fileNameOf } from '@orden/chats/file-name'
import { until } from '../../../platform/src/api'
import { MemoryServer } from '../memory-server'
import type { ChatMember } from '../shapes'
import { ChatPage } from './chat.svelte'
import { useStore } from './source.svelte'

const EMIL: Who = 'user:emil'
export const LUCILE: Who = 'user:lucile'
const MIA: Who = 'user:mia'
const PAUL: Who = 'user:paul'
const TEAM: ChatMember[] = [
  { who: EMIL, name: 'Emil Vinu', role: 'owner' },
  { who: LUCILE, name: 'Lucile', role: 'write' },
  { who: MIA, name: 'Mia Keller', role: 'write' },
  { who: PAUL, name: 'Paul Okafor', role: 'write' },
]
const MINUTE = 60_000
function pictureOf(hue: number): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue} 55% 62%)"/>` +
    `<stop offset="1" stop-color="hsl(${(hue + 50) % 360} 60% 38%)"/></linearGradient></defs>` +
    `<rect width="480" height="320" fill="url(#g)"/>` +
    `<circle cx="360" cy="90" r="38" fill="hsl(${(hue + 30) % 360} 80% 85%)" opacity=".8"/>` +
    `<path d="M0 260 L140 150 L250 240 L330 190 L480 290 L480 320 L0 320 Z" fill="hsl(${hue} 40% 25%)" opacity=".7"/>` +
    `</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
function voice(): number[] {
  return Array.from({ length: 64 }, (_, at) =>
    Math.round(60 + 150 * Math.abs(Math.sin(at / 3.1)) * (0.75 + Math.sin(at * 7) / 4)),
  )
}
export async function seeded(root = '/spaces/Team') {
  const now = Date.now()
  let at = now
  const server = new MemoryServer(EMIL, () => at)
  const chat = (name: string) => server.add(`/spaces/Team/${name}.chat`, TEAM, { root })
  const file = (hue: number, name: string, more: Omit<FileRef, 'hash' | 'name'>): FileRef => ({
    hash: server.filed(pictureOf(hue)),
    name: fileNameOf(name),
    ...more,
  })
  const picture = (hue: number, name: string, width: number, height: number): FileRef =>
    file(hue, name, { size: 240_000, type: 'image/webp', width, height, preview: server.filed(pictureOf(hue)) })
  const thesis = chat('thesis')
  const general = chat('general')
  chat('design')
  const yesterday = new Date(now - 24 * 60 * MINUTE)
  yesterday.setHours(16, 40, 0, 0)
  const start = yesterday.getTime()
  const say = (minutes: number, who: Who, body: string, more: Partial<Post> = {}) => {
    at = start + minutes * MINUTE
    return server.speak(thesis, who, body, more)
  }
  const event = (minutes: number, who: Who, made: Event) => {
    at = start + minutes * MINUTE
    server.place(thesis, who, made)
  }
  const react = (minutes: number, who: Who, target: string, emoji: string) =>
    event(minutes, who, { kind: 'react', id: server.id(), target, emoji, on: true })
  event(0, EMIL, { kind: 'meta', id: server.id(), topic: 'Chapters, deadlines, the defence' })
  const draft = say(0, EMIL, 'Draft of chapter 3 is up: [[Chapter 3]] has the second experiment in it.')
  react(1, EMIL, draft, '🎉')
  react(2, LUCILE, draft, '🎉')
  react(3, MIA, draft, '👀')
  say(1, EMIL, 'The figures are still the **old** ones, I’ll redo them tomorrow.')
  const reading = say(12, LUCILE, 'Reading it tonight')
  say(22, MIA, 'Same, the figures look good already', { parent: reading })
  say(30, LUCILE, 'Section 3.2 needs a citation for the solver', { parent: reading })
  say(14, MIA, 'Here is the plot script, in case anybody wants to rerun it:')
  say(14.5, MIA, '```python\nfor run in runs:\n    plot(run.residuals, label=run.name)\n```')
  const poll = say(40, PAUL, '', {
    poll: {
      question: 'When do we meet about the defence?',
      answers: ['Monday morning', 'Tuesday after lunch', 'Thursday'],
      several: false,
      ends: now + 2 * 24 * 60 * MINUTE,
    },
  })
  for (const [who, answer] of [
    [EMIL, 1],
    [LUCILE, 1],
    [MIA, 0],
  ] as const) {
    event(41, who, { kind: 'vote', id: server.id(), target: poll, answers: [answer] })
  }
  const pinned = say(43, PAUL, 'Defence is on **14 November**, room HG F 3. Slides due the week before.')
  event(44, PAUL, { kind: 'pin', id: server.id(), target: pinned, on: true })
  react(45, LUCILE, pinned, '👍')
  react(45, MIA, pinned, '👍')
  react(46, EMIL, pinned, '❤️')
  const edited = say(50, EMIL, 'I moved the related work into chapter 2')
  event(52, EMIL, {
    kind: 'edit',
    id: server.id(),
    target: edited,
    body: 'I moved the related work into chapter 2, and cut a page from it',
  })
  say(55, LUCILE, 'Photos from the lab today', {
    files: [1, 2, 3, 4].map((n) => picture(n * 45, `lab-${n}.webp`, 1200, 900)),
  })
  say(58, PAUL, 'The paper Lucile mentioned:', {
    preview: {
      url: 'https://arxiv.org/abs/2410.01234',
      title: 'Sparse solvers at scale: a survey',
      site: 'arXiv',
      text: 'We review iterative and direct methods for large sparse linear systems arising in simulation.',
    },
  })
  say(60, MIA, 'and the dataset', {
    files: [file(0, 'residuals-2026-10.csv', { size: 1_840_000, type: 'text/csv' })],
  })
  await server.postRead(thesis, server.room(thesis).chat.head)
  const morning = new Date(now)
  morning.setHours(9, 0, 0, 0)
  const later = (minutes: number) => (morning.getTime() - start) / MINUTE + minutes
  const quote = say(later(14), MIA, '', {
    files: [file(0, 'voice.webm', { size: 96_000, type: 'audio/webm', seconds: 42, wave: voice() })],
  })
  say(later(16), LUCILE, '@Emil Vinu can you look at the conclusion before Friday?', { mentions: [EMIL] })
  say(later(17), LUCILE, '', { files: [picture(220, 'whiteboard.webp', 1600, 1000)] })
  say(later(19), PAUL, 'Seen the voice note, agree with all of it', { quote })
  say(later(20), PAUL, '🎉🎉')
  at = now - 3 * 60 * MINUTE
  server.speak(general, LUCILE, 'Lunch at 12?')
  at = now - 2 * 60 * MINUTE
  server.speak(general, PAUL, 'Yes')
  await server.postRead(general, server.room(general).chat.head)
  at = now
  server.delay = 250
  const store = await server.store()
  useStore(store)
  return { server, store, thesis, messages: () => [...server.room(thesis).chat.messages().values()] }
}
export async function conversation() {
  const server = new MemoryServer(EMIL)
  const chat = server.add('/spaces/Team/thesis.chat', TEAM.slice(0, 2))
  server.speak(chat, EMIL, 'Draft of chapter 3 is up')
  server.speak(chat, LUCILE, 'Reading it tonight')
  const store = await server.store()
  useStore(store)
  const page = new ChatPage(chat)
  await until(() => page.messages.length === 2 && page.members.length === 2)
  const [mine, theirs] = page.messages
  if (!mine || !theirs) throw new Error('the seeded chat has no message of each')
  return { server, store, page, mine, theirs }
}
export async function bigChat(count: number) {
  let at = Date.now() - count * MINUTE
  const server = new MemoryServer(EMIL, () => at)
  const chat = server.add('/spaces/Team/big.chat', TEAM)
  for (let n = 0; n < count; n++) {
    at += MINUTE / 2 + (n % 7) * 9000
    const { who } = TEAM[n % TEAM.length] ?? { who: EMIL }
    server.speak(chat, who, `Message ${n + 1}${n % 5 === 0 ? '\nwith a second line' : ''}`)
  }
  await server.postRead(chat, count)
  const store = await server.store()
  useStore(store)
  return { server, store, chat }
}
