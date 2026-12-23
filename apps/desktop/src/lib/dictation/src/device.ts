import { answer, frameWord, isRecord, method, nearestLanguage, parsed, systemLocale } from '../../platform/src/api'
import type { Hooks, Listening } from './listening'
import { type Field, Spot } from './spot'

export function speechRecogniser(): unknown {
  const held = globalThis as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
  const found = held.SpeechRecognition ?? held.webkitSpeechRecognition
  return typeof found === 'function' ? found : undefined
}
export interface Hearer {
  heard: (words: string, sure: boolean) => void
  level: (level: number) => void
  ended: (trouble?: string) => void
}
export interface Recogniser {
  finish: () => Promise<void>
  stop: () => void
}
interface Result {
  isFinal: boolean
  0?: { transcript: string }
}
interface WebRecogniser {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: { results: ArrayLike<Result | undefined> }) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  onspeechstart: (() => void) | null
  onspeechend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
const REFUSED = 'That microphone could not be opened.'
const LAST_WORDS = 1_500
const MOST_RESTARTS = 3
let takeOver: (() => void) | null = null
export async function recognise(to: Hearer): Promise<Recogniser> {
  takeOver?.()
  let source: Recogniser | null = null
  let over = false
  let live = ''
  const stop = () => {
    if (over) return
    over = true
    source?.stop()
    if (takeOver === end) takeOver = null
  }
  const settle = () => {
    if (live) to.heard(live, true)
    live = ''
  }
  const end = (trouble?: string) => {
    if (over) return
    settle()
    stop()
    to.ended(trouble)
  }
  takeOver = end
  const hearer: Hearer = {
    heard: (words, sure) => {
      if (over) return
      live = sure ? '' : words
      to.heard(words, sure)
    },
    level: (level) => {
      if (!over) to.level(level)
    },
    ended: end,
  }
  const isOver = () => over
  try {
    const listen = method('listen')
    const word = listen ? await frameWord() : ''
    if (listen && !word) throw new Error(REFUSED)
    if (!isOver()) source = listen ? onPhone(listen, word, hearer) : onWeb(hearer)
  } catch (error) {
    stop()
    throw error
  }
  return {
    finish: async () => {
      if (over) return
      await source?.finish()
      if (isOver()) return
      settle()
      stop()
    },
    stop,
  }
}
type Listens = (word: string, on: boolean) => boolean
function onPhone(listen: Listens, word: string, to: Hearer): Recogniser {
  let began = false
  answer('__ordenHeard', (json: string) => {
    const said = parsed(json)
    if (!isRecord(said)) return
    began ||= said.state === 'listening'
    if (typeof said.level === 'number') to.level(Math.min(1, Math.max(0, (said.level + 2) / 12)))
    if (typeof said.partial === 'string') to.heard(` ${said.partial.trim()}`, false)
    if (typeof said.text === 'string' && said.text.trim()) to.heard(` ${said.text.trim()}`, true)
    if (said.state === 'refused') to.ended(REFUSED)
    if (said.state === 'off' && began) to.ended()
  })
  listen(word, true)
  return {
    finish: () => Promise.resolve(),
    stop: () => {
      answer('__ordenHeard', undefined)
      listen(word, false)
    },
  }
}
function onWeb(to: Hearer): Recogniser {
  const makes = speechRecogniser() as (new () => WebRecogniser) | undefined
  if (!makes) throw new Error(REFUSED)
  const one = new makes()
  let sure = 0
  let unsure = ''
  let restarts = 0
  let lastWords: (() => void) | null = null
  one.continuous = true
  one.interimResults = true
  one.lang = nearestLanguage(systemLocale())
  one.onresult = (event) => {
    restarts = 0
    const all = Array.from(event.results, (result, at) => {
      const words = result?.[0]?.transcript ?? ''
      return { sure: result?.isFinal === true, words: at ? words : ` ${words.trimStart()}` }
    })
    for (; all[sure]?.sure; sure++) to.heard(all[sure]?.words ?? '', true)
    unsure = all.slice(sure).reduce((words, result) => words + result.words, '')
    if (unsure) to.heard(unsure, false)
  }
  one.onspeechstart = () => to.level(0.6)
  one.onspeechend = () => to.level(0)
  one.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') to.ended(REFUSED)
  }
  one.onend = () => {
    if (lastWords) {
      lastWords()
      return
    }
    sure = 0
    if (unsure) to.heard(unsure, true)
    unsure = ''
    if (++restarts > MOST_RESTARTS) {
      to.ended()
      return
    }
    try {
      one.start()
    } catch {
      to.ended()
    }
  }
  one.start()
  return {
    finish: () =>
      new Promise<void>((done) => {
        const timer = setTimeout(done, LAST_WORDS)
        lastWords = () => {
          clearTimeout(timer)
          done()
        }
        try {
          one.stop()
        } catch {
          done()
        }
      }),
    stop: () => {
      one.onresult = null
      one.onend = null
      one.onerror = null
      try {
        one.abort()
      } catch {
        // Already stopped, which is where this wanted it.
      }
    },
  }
}
export async function listenOnDevice(field: Field, hooks: Hooks): Promise<Listening> {
  let sure = ''
  let live = ''
  let recogniser: Recogniser | null = null
  const spot = new Spot(field, () => {
    recogniser?.stop()
    done()
    hooks.ended()
  })
  const done = () => {
    hooks.level(0)
    spot.release()
  }
  try {
    recogniser = await recognise({
      heard: (words, isSure) => {
        if (isSure) sure += words
        live = isSure ? '' : words
        spot.show(sure + live, !!live.trim())
      },
      level: hooks.level,
      ended: (trouble) => {
        done()
        if (trouble) hooks.trouble(trouble)
        hooks.ended()
      },
    })
  } catch (error) {
    spot.release()
    throw error
  }
  const { finish, stop } = recogniser
  return {
    finish: () => finish().finally(done),
    cancel: () => {
      stop()
      spot.restore()
      done()
    },
  }
}
