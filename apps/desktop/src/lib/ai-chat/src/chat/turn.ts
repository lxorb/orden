import type { Draft } from '../../../ai-providers/src/api'
import type { Ended, Once } from '../commands/types'
import type { Around } from '../store/gather'
import type { Mention } from '../store/mentions'

type Mark = 'next' | 'back' | 'going' | 'steering' | 'sent'
export interface Word {
  readonly id: string
  readonly at: Mark
  readonly text: string
  readonly chips: Mention[]
  readonly around: Around
  readonly once?: Once
  readonly edit?: string | undefined
  readonly settle?: (ended: Ended) => void
  readonly work?: (run: Running) => Promise<Ended>
  readonly shown?: Draft
}
export interface Running {
  readonly signal: AbortSignal
  readonly tell: (event: RunEvent) => void
}
export type Turn =
  | { readonly at: 'rest' | 'elsewhere' }
  | { readonly at: 'limited' | 'waiting'; readonly until: number }
  | { readonly at: 'claiming' | 'withdrawn' | 'answering' | 'asking' | 'stopping' | 'lost'; readonly run: number }
  | { readonly at: 'ending'; readonly run: number; readonly until: number | null }
export interface Chat {
  readonly turn: Turn
  readonly words: readonly Word[]
  readonly runs: number
}
type RunEvent =
  | { type: 'refused' | 'claimed' | 'asked' | 'ask' | 'answered' | 'lost' | 'settled' }
  | { type: 'took' | 'declined'; id: string }
  | { type: 'end'; until: number | null; ids: readonly string[] }
type ChatEvent =
  | { type: 'say' | 'put' | 'steer'; word: Word }
  | { type: 'go' | 'drop'; id: string }
  | { type: 'edit'; id: string; text: string }
  | { type: 'save'; text?: string }
  | { type: 'move'; from: number; to: number }
  | { type: 'file'; ids: readonly string[]; whole: boolean }
  | { type: 'leave' | 'taken' | 'freed' | 'wait' | 'unwait' | 'gone' }
export type TurnEvent = (RunEvent & { run: number }) | ChatEvent | { type: 'stop'; run?: number }

export const saidNow = (text: string): Word => ({
  id: crypto.randomUUID(),
  at: 'next',
  text,
  chips: [],
  around: { front: null, selection: '' },
})
export const START: Chat = { turn: { at: 'rest' }, words: [], runs: 0 }
export const isQueued = ({ at }: Word): boolean => at === 'next' || at === 'back'
export const isLive = ({ at }: Turn): boolean =>
  at === 'claiming' || at === 'answering' || at === 'asking' || at === 'stopping' || at === 'lost'
export const isAway = ({ at }: Turn): boolean => at === 'elsewhere' || at === 'lost'
export const isHeld = ({ at }: Turn): boolean =>
  at === 'answering' || at === 'asking' || at === 'stopping' || at === 'ending'
export const isUp = (turn: Turn): turn is Turn & { at: 'answering' | 'asking' } =>
  turn.at === 'answering' || turn.at === 'asking'
const isFree = ({ at }: Turn): boolean => at === 'rest' || at === 'limited' || at === 'waiting'
const isProgram = (one: Word): boolean => !!one.settle || !!one.work
const isUnasked = ({ at }: Word): boolean => at === 'going' || at === 'steering'

function mark(chat: Chat, which: (one: Word) => boolean, at: Mark): Chat {
  if (!chat.words.some((one) => which(one) && one.at !== at)) return chat
  return { ...chat, words: chat.words.map((one) => (which(one) ? { ...one, at } : one)) }
}
function without(chat: Chat, which: (one: Word) => boolean): Chat {
  return chat.words.some(which) ? { ...chat, words: chat.words.filter((one) => !which(one)) } : chat
}
function ahead(chat: Chat, word: Word): Chat {
  const others = chat.words.filter((one) => one.id !== word.id)
  return { ...chat, words: [...others.filter((one) => !isQueued(one)), word, ...others.filter(isQueued)] }
}
const workless = (chat: Chat): Chat => without(chat, (one) => !!one.work)
function begin(chat: Chat, word: Word): Chat {
  const run = chat.runs + 1
  return {
    ...ahead(workless(chat), { ...word, at: 'going', edit: undefined }),
    turn: { at: 'claiming', run },
    runs: run,
  }
}
function onward(chat: Chat): Chat {
  const ready = chat.words.filter((one) => one.at === 'next')
  const first = ready.find((one) => one.work) ?? ready[0]
  return first && first.edit === undefined && isFree(chat.turn) ? begin(chat, first) : chat
}
const handBack = (chat: Chat, at: 'next' | 'back'): Chat =>
  mark(
    without(chat, (one) => one.at === 'going' && isProgram(one)),
    isUnasked,
    at,
  )
const hold = (chat: Chat): Chat =>
  mark(
    without(chat, (one) => isQueued(one) && isProgram(one)),
    isQueued,
    'back',
  )
const edited = (chat: Chat, change: (one: Word) => Word): Chat => ({
  ...chat,
  words: chat.words.map((one) => (one.edit === undefined ? one : { ...change(one), edit: undefined })),
})

function ofRun(chat: Chat, run: number, event: RunEvent): Chat {
  const { turn } = chat
  if (!('run' in turn) || turn.run !== run) return chat
  const up = isUp(turn)
  switch (event.type) {
    case 'refused': {
      if (turn.at !== 'claiming') return chat
      return { ...mark(workless(chat), isUnasked, 'next'), turn: { at: 'elsewhere' } }
    }
    case 'claimed':
      if (turn.at !== 'claiming' || !chat.words.some((one) => one.at === 'going')) return chat
      return { ...chat, turn: { at: 'answering', run } }
    case 'asked':
      return mark(
        without(chat, (one) => one.at === 'going' && isProgram(one)),
        (one) => one.at === 'going',
        'sent',
      )
    case 'took':
      return mark(chat, (one) => one.id === event.id && one.at === 'steering', 'sent')
    case 'declined': {
      const at = turn.at === 'stopping' ? 'back' : 'next'
      return mark(chat, (one) => one.id === event.id && one.at === 'steering', at)
    }
    case 'ask':
      return turn.at === 'answering' ? { ...chat, turn: { at: 'asking', run } } : chat
    case 'answered':
      return turn.at === 'asking' ? { ...chat, turn: { at: 'answering', run } } : chat
    case 'lost': {
      if (turn.at === 'lost' || turn.at === 'withdrawn') return chat
      return { ...handBack(workless(chat), turn.at === 'stopping' ? 'back' : 'next'), turn: { at: 'lost', run } }
    }
    case 'end': {
      if (!up && turn.at !== 'stopping') return chat
      const open = mark(chat, (one) => one.at === 'sent' && !event.ids.includes(one.id), 'steering')
      const refused = up && open.words.some((one) => one.at === 'going' && !isProgram(one))
      const held = refused ? mark(workless(open), (one) => isQueued(one) && !isProgram(one), 'back') : open
      const left = handBack(held, refused || !up ? 'back' : 'next')
      return { ...left, turn: { at: 'ending', run, until: event.until } }
    }
    case 'settled': {
      if (turn.at === 'lost') return { ...chat, turn: { at: 'elsewhere' } }
      if (turn.at !== 'ending' && turn.at !== 'withdrawn') return chat
      const until = turn.at === 'ending' ? turn.until : null
      return onward({ ...chat, turn: until === null ? { at: 'rest' } : { at: 'limited', until } })
    }
  }
}
function stopped(chat: Chat): Chat {
  const { turn } = chat
  const held = hold(chat)
  if (turn.at === 'claiming') return { ...handBack(held, 'back'), turn: { at: 'withdrawn', run: turn.run } }
  if (turn.at === 'waiting') return { ...held, turn: { ...turn, at: 'limited' } }
  return isUp(turn) ? { ...held, turn: { at: 'stopping', run: turn.run } } : held
}
function ofChat(chat: Chat, event: ChatEvent): Chat {
  const { turn, words } = chat
  switch (event.type) {
    case 'say': {
      const { word } = event
      const open = isProgram(word) ? chat : mark(chat, isQueued, 'next')
      if (isFree(turn)) return begin(open, word)
      if (word.work) return turn.at === 'ending' || turn.at === 'withdrawn' ? ahead(chat, word) : chat
      return { ...open, words: [...open.words, word] }
    }
    case 'put':
      return ahead(chat, { ...event.word, at: 'back' })
    case 'steer':
      return isUp(turn)
        ? ahead(chat, { ...event.word, at: 'steering' })
        : onward(ahead(chat, { ...event.word, at: 'next' }))
    case 'go': {
      const word = words.find((one) => one.id === event.id && isQueued(one))
      if (!word) return chat
      return isFree(turn) ? begin(chat, word) : ahead(chat, { ...word, at: 'next' })
    }
    case 'drop':
      return onward(without(chat, (one) => one.id === event.id))
    case 'edit': {
      const { id, text } = event
      return onward({ ...chat, words: words.map((one) => ({ ...one, edit: one.id === id ? text : undefined })) })
    }
    case 'save':
      return onward(edited(chat, (one) => ({ ...one, text: event.text ?? one.text })))
    case 'leave':
      return onward(edited(chat, (one) => ({ ...one, at: 'back' })))
    case 'move': {
      const list = words.filter(isQueued)
      list.splice(Math.max(0, event.to), 0, ...list.splice(event.from, 1))
      return { ...chat, words: [...words.filter((one) => !isQueued(one)), ...list] }
    }
    case 'file': {
      const left = without(chat, (one) => event.ids.includes(one.id))
      return event.whole ? mark(left, (one) => one.at === 'sent', 'back') : left
    }
    case 'taken':
      return isFree(turn) ? { ...chat, turn: { at: 'elsewhere' } } : chat
    case 'freed':
      return turn.at === 'elsewhere' ? onward({ ...chat, turn: { at: 'rest' } }) : chat
    case 'wait':
      return turn.at === 'limited' ? { ...chat, turn: { ...turn, at: 'waiting' } } : chat
    case 'unwait':
      return turn.at === 'waiting' ? { ...chat, turn: { ...turn, at: 'limited' } } : chat
    case 'gone':
      return { ...START, runs: chat.runs }
  }
}
export const dropped = (was: Chat, now: Chat): readonly Word[] =>
  was.words
    .filter((one) => isQueued(one) || was.turn.at === 'claiming')
    .filter(({ id }) => !now.words.some((one) => one.id === id))
export function next(chat: Chat, event: TurnEvent): Chat {
  if (event.type === 'stop') {
    const { run } = event
    return run === undefined || ('run' in chat.turn && chat.turn.run === run) ? stopped(chat) : chat
  }
  return 'run' in event ? ofRun(chat, event.run, event) : ofChat(chat, event)
}
