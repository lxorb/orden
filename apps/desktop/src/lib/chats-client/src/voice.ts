import type { FileRef } from '@orden/chats'
import { ulid } from '@orden/chats/ids'
import { portOf } from '@orden/contracts'
import { owed, oweTogether, type Owing } from '../../held-database/src/api'
import { holdIfFree, log, oneAtATime } from '../../platform/src/api'
import type { HeldFile } from './held-files.svelte'
import { drop } from './kept-cache'
import { hold } from './view/attachments.svelte'
import { sound } from './view/prepare'

interface Piece extends Pick<HeldFile, 'who' | 'draft'> {
  readonly recording: string
  readonly at: number
  readonly seconds: number
  readonly extension: string
  readonly bytes: ArrayBuffer
}
export interface Voice {
  keep(): Promise<FileRef[]>
  drop(): Promise<void>
}
const pieces = owed<Piece>('chat-voice')
const waits = (error: unknown): void => log('warn', `chats: a recording waits: ${String(error)}`)
const alone = (recording: string) => holdIfFree(`orden:recording:${recording}`)
const owing = (taken: readonly Piece[], stay: boolean): Owing[] =>
  taken.flatMap((one) =>
    one.who === null
      ? []
      : [pieces.owing(one.who, `${one.recording}:${String(one.at)}`, () => (stay ? one : undefined))],
  )
async function filed(taken: readonly Piece[]): Promise<FileRef[]> {
  const last = taken.at(-1)
  if (!last) return []
  const { extension, seconds } = last
  const type = `audio/${extension === 'm4a' ? 'mp4' : extension}`
  const blob = new Blob(
    taken.map((one) => one.bytes),
    { type },
  )
  const heard = await sound(await blob.arrayBuffer()).catch(() => ({}))
  const voice = { blob, name: `voice.${extension}`, type, seconds, ...heard }
  return (await hold([voice], last, owing(taken, false))).map((one) => one.ref)
}
export async function recordVoice(into: Pick<HeldFile, 'who' | 'draft'>): Promise<Voice> {
  const voice = portOf('voice')
  if (!voice.ok) throw new Error(voice.error.message)
  const recording = ulid(Date.now(), Math.random)
  const free = await alone(recording)
  const taken: Piece[] = []
  let landed = 0
  const land = oneAtATime(async () => {
    const now = taken.length
    await oweTogether(owing(taken.slice(landed), true)).then(() => (landed = now), waits)
  })
  const started = performance.now()
  try {
    const microphone = await voice.value.record((bytes, extension) => {
      const seconds = (performance.now() - started) / 1000
      taken.push({ ...into, recording, at: taken.length, seconds, extension, bytes })
      void land()
    })
    const ended = async <T>(work: () => Promise<T>) => {
      try {
        await microphone.stop()
        await land()
        return await work()
      } finally {
        free?.()
      }
    }
    return {
      keep: () => ended(() => filed(taken)),
      drop: () => ended(() => oweTogether(owing(taken, false))).catch(waits),
    }
  } catch (error) {
    free?.()
    throw error
  }
}
export async function finishLeft(who: string): Promise<void> {
  const left = () => pieces.of(who).then((rows) => rows.map((one) => one.value))
  const found = await left().catch(waits)
  for (const recording of new Set(found?.map((one) => one.recording))) {
    const free = await alone(recording)
    if (!free) continue
    await left()
      .then((rows) => filed(rows.filter((one) => one.recording === recording)))
      .catch(waits)
      .finally(free)
  }
}
export const dropLeft = (who: string): Promise<void> => drop(pieces, who, () => true).catch(waits)
export function wordsInVoice(bytes: ArrayBuffer): Promise<string> {
  const voice = portOf('voice')
  return voice.ok ? voice.value.wordsIn(bytes) : Promise.reject(new Error(voice.error.message))
}
