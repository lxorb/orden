import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Session } from './listening'
import type { Take } from './recorder/take'
import { joined, RATE, room, voice } from './sound.fixture'

interface Asked {
  seconds: number
  prompt: string
  final: boolean
}
let box: HTMLElement
let field: HTMLTextAreaElement
let asked: Asked[]
let answer: (asked: Asked) => string | Promise<string>
let stopped: boolean
let feeding: ((samples: Float32Array) => void) | null
let ended: number
const opens = (heard: (sound: Float32Array) => void): Promise<Take> => {
  feeding = (samples) => {
    for (let at = 2048; at < samples.length + 2048; at += 2048) {
      heard(samples.subarray(0, Math.min(at, samples.length)))
    }
  }
  const stop = async () => {
    stopped = true
    await settled()
  }
  const microphone = { type: '', stop }
  return Promise.resolve({ id: '', into: '', owes: false, microphone, stop, drop: stop, letGo: () => undefined })
}
const hears = async (samples: Float32Array, prompt: string, final: boolean) => {
  const one = { seconds: samples.length / RATE, prompt, final }
  asked.push(one)
  return answer(one)
}
function session(words: readonly string[] = [], every = 0): Session {
  return new Session(
    field,
    words,
    hears,
    every,
    {
      level: () => undefined,
      over: () => undefined,
      ended: () => ended++,
    },
    opens,
  )
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))
async function hearing(sound: Float32Array, words: readonly string[] = [], every = 0) {
  const one = session(words, every)
  await one.open()
  feeding?.(sound)
  await settled()
  return one
}
beforeEach(() => {
  box = document.createElement('div')
  field = document.createElement('textarea')
  box.append(field)
  document.body.append(box)
  Object.defineProperty(field, 'offsetParent', { get: () => box })
  field.value = 'Notiz: '
  field.focus()
  field.setSelectionRange(7, 7)
  asked = []
  answer = () => 'live words'
  stopped = false
  feeding = null
  ended = 0
})
afterEach(() => box.remove())
describe('a dictation', () => {
  test('shows live words as live while the voice goes on', async () => {
    await hearing(joined(room(0.5), voice(2)))
    expect(asked.length).toBeGreaterThan(0)
    expect(asked.every((pass) => !pass.final)).toBe(true)
    expect(field.value).toBe('Notiz: live words')
    expect(box.querySelector('[data-heard] mark')?.textContent).toBe('live words')
  })
  test('writes the final words in place of the live ones, heard whole, as plain text', async () => {
    const one = await hearing(joined(room(0.5), voice(3), room(0.5)), ['Weißmüller'])
    answer = () => 'Frag Jürgen Weißmüller.'
    asked = []
    await one.finish()
    expect(stopped).toBe(true)
    expect(asked).toHaveLength(1)
    expect(asked[0]!.seconds).toBeGreaterThan(3)
    expect(asked[0]!.seconds).toBeLessThan(4)
    expect(asked[0]!.final).toBe(true)
    expect(asked[0]!.prompt).toBe('Weißmüller. Notiz:')
    expect(field.value).toBe('Notiz: Frag Jürgen Weißmüller.')
    expect(box.querySelector('[data-heard]')).toBeNull()
  })
  test('cancelled while its words are written down, leaves the field as it was and writes nothing later', async () => {
    const one = await hearing(joined(room(0.5), voice(3), room(0.5)))
    let answered: (said: string) => void = () => undefined
    answer = () => new Promise<string>((done) => (answered = done))
    const finished = one.finish()
    await settled()
    one.cancel()
    expect(field.value).toBe('Notiz: ')
    answered('Too late.')
    await finished
    expect(field.value).toBe('Notiz: ')
  })
  test('sends nothing for silence, and leaves the field as it was', async () => {
    const one = await hearing(room(4))
    await one.finish()
    expect(asked).toEqual([])
    expect(field.value).toBe('Notiz: ')
  })
  test('drops what silence comes back as', async () => {
    answer = () => 'Untertitel der Amara.org-Community'
    const one = await hearing(joined(room(0.5), voice(1.5)))
    await one.finish()
    expect(field.value).toBe('Notiz: ')
  })
  test('puts the field back on Escape, and closes the microphone', async () => {
    const one = await hearing(joined(room(0.5), voice(2)))
    one.cancel()
    expect(stopped).toBe(true)
    expect(field.value).toBe('Notiz: ')
  })
  test('ends a stretch at a pause and goes on after it', async () => {
    let count = 0
    answer = (pass) => (pass.seconds > 4 ? 'Erster Satz.' : `weiter ${++count}`)
    await hearing(joined(voice(4.5), room(1.2), voice(1.5)))
    expect(field.value).toMatch(/^Notiz: Erster Satz\. weiter \d+$/)
  })
  test('stops the live words when a live pass fails, and still writes the final ones', async () => {
    answer = () => Promise.reject(new Error('the network'))
    const one = await hearing(joined(room(0.5), voice(2)))
    const live = asked.length
    feeding?.(joined(room(0.5), voice(4)))
    await settled()
    expect(asked.length).toBe(live)
    answer = () => 'Endlich.'
    await one.finish()
    expect(field.value).toBe('Notiz: Endlich.')
  })
  test('keeps the live words and the sound when the final pass fails, and writes all of it when tried again', async () => {
    const one = await hearing(joined(room(0.5), voice(2)))
    answer = () => Promise.reject(new Error('That key was refused.'))
    await expect(one.finish()).rejects.toThrow('That key was refused.')
    await expect(one.finish({ field, engine: 'device', words: [] })).rejects.toThrow('That key was refused.')
    expect(field.value).toBe('Notiz: live words')
    expect(box.querySelector('[data-heard]')).toBeNull()
    answer = () => 'Endlich.'
    await one.finish({ field, engine: 'device', words: [] })
    expect(asked.at(-1)).toEqual({ ...asked.at(-2), prompt: 'Notiz:' })
    expect(field.value).toBe('Notiz: Endlich.')
  })
  test('tried again after its words were changed, or in another field, writes beside what is there', async () => {
    const one = await hearing(joined(room(0.5), voice(2)))
    answer = () => Promise.reject(new Error('the network'))
    await expect(one.finish()).rejects.toThrow('the network')
    field.value = 'Notiz: lively words'
    field.setSelectionRange(19, 19)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    answer = () => 'Endlich.'
    await one.finish({ field, engine: 'device', words: [] })
    expect(field.value).toBe('Notiz: lively words Endlich.')
    const other = document.createElement('textarea')
    box.append(other)
    await one.finish({ field: other, engine: 'device', words: [] })
    expect(other.value).toBe('Endlich.')
  })
  test.each(['listens', 'writes', 'has failed'])(
    'its field goes and comes back with its draft while it %s: tried again, the words are there once',
    async (when) => {
      let draft = field.value
      field.addEventListener('input', () => (draft = field.value))
      const one = await hearing(joined(room(0.5), voice(2)))
      expect(draft).toBe('Notiz: live words')
      if (when === 'writes') {
        answer = () => new Promise<string>(() => undefined)
        void one.finish()
        await settled()
      }
      if (when === 'has failed') {
        answer = () => Promise.reject(new Error('the network'))
        await expect(one.finish()).rejects.toThrow('the network')
      }
      expect(one.leave()).toBe(true)
      const back = document.createElement('textarea')
      back.value = draft
      box.append(back)
      answer = () => 'Endlich.'
      await one.finish({ field: back, engine: 'device', words: [] })
      expect(back.value).toBe('Notiz: Endlich.')
    },
  )
  test.each([4, 40])(
    'shown words stay where later passes hear nothing, the last ones too: %s seconds',
    async (more) => {
      const one = await hearing(joined(room(0.5), voice(2)))
      expect(field.value).toBe('Notiz: live words')
      answer = () => ''
      feeding?.(joined(room(0.5), voice(more)))
      await settled()
      expect(field.value).toBe('Notiz: live words')
      await one.finish()
      expect(field.value).toBe('Notiz: live words')
    },
  )
  test('failed in one field and tried again in another, moves its words there, also when that fails', async () => {
    const one = await hearing(joined(room(0.5), voice(2)))
    answer = () => Promise.reject(new Error('the network'))
    await expect(one.finish()).rejects.toThrow('the network')
    const other = document.createElement('textarea')
    box.append(other)
    await expect(one.finish({ field: other, engine: 'device', words: [] })).rejects.toThrow('the network')
    expect([field.value, other.value]).toEqual(['Notiz: ', 'live words'])
    answer = () => 'Endlich.'
    await one.finish({ field: other, engine: 'device', words: [] })
    expect([field.value, other.value]).toEqual(['Notiz: ', 'Endlich.'])
  })
  test('leaves other words that were put in the field meanwhile alone', async () => {
    const one = await hearing(joined(room(0.5), voice(2)))
    field.value = 'The draft of another chat'
    one.leave()
    expect(field.value).toBe('The draft of another chat')
  })
  test('waits between live passes as long as its road asks', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1_000)
    await hearing(joined(room(0.5), voice(3)), [], 2_500)
    expect(asked).toHaveLength(1)
    vi.restoreAllMocks()
  })
  test('ends when the reader types into its words, leaving them as they are', async () => {
    await hearing(joined(room(0.5), voice(2)))
    field.value = 'Notiz: lively words'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    expect(ended).toBe(1)
    expect(stopped).toBe(true)
    expect(field.value).toBe('Notiz: lively words')
  })
  test('typed into after its live words stopped, still owes what was said since', async () => {
    const one = await hearing(joined(room(0.5), voice(2)))
    answer = () => Promise.reject(new Error('the network'))
    feeding?.(joined(room(0.5), voice(6)))
    await settled()
    field.value = `${field.value}!`.replace('live', 'lively')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    expect(one.leave()).toBe(true)
    asked = []
    answer = () => 'And the rest.'
    await one.finish({ field, engine: 'device', words: [] })
    expect(asked[0]!.seconds).toBeLessThan(5)
    expect(field.value).toMatch(/lively.*And the rest\./)
  })
})
