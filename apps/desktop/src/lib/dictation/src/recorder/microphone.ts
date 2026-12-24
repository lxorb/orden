import { quietly } from '../../../platform/src/api'
import type { VoiceRecording } from '@orden/contracts'
import { bestContainer, extensionOf } from './container'

const HANDOVER = 1_000
const PATIENCE = 20_000
const FULL = 'That is as much as one recording may hold.'
export const MOST_BYTES = 24 * 1024 * 1024
export function closeMicrophone(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop()
}
export async function openMicrophone(over: () => void = () => undefined): Promise<MediaStream> {
  const opening = navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  let ran = 0
  const gaveUp = new Promise<never>((_resolve, reject) => {
    ran = window.setTimeout(() => {
      reject(new Error('That microphone could not be opened.'))
      opening.then(closeMicrophone, quietly)
    }, PATIENCE)
  })
  try {
    const stream = await Promise.race([opening, gaveUp])
    for (const track of stream.getTracks()) track.onended = () => over()
    return stream
  } finally {
    window.clearTimeout(ran)
  }
}
export interface Microphone {
  readonly type: string
  stop(): Promise<void>
}
export type Hand = (blob: Blob, type: string) => void
export async function listen(piece: Hand, over: (why: string) => void = () => undefined): Promise<Microphone> {
  const type = bestContainer()
  if (type === null) throw new Error('this build cannot record')
  const stream = await openMicrophone()
  try {
    return listening(stream, type, piece, over)
  } catch (error) {
    closeMicrophone(stream)
    throw error
  }
}
function listening(stream: MediaStream, type: string, piece: Hand, over: (why: string) => void): Microphone {
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {})
  const typeNow = () => recorder.mimeType || type || 'audio/webm'
  let held = 0
  recorder.ondataavailable = ({ data }) => {
    if (!data.size) return
    held += data.size
    piece(data, typeNow())
    if (held >= MOST_BYTES && recorder.state === 'recording') recorder.stop()
  }
  const ended = new Promise<void>((done) => {
    recorder.onstop = () => {
      closeMicrophone(stream)
      done()
      over(held >= MOST_BYTES ? FULL : '')
    }
  })
  recorder.start(HANDOVER)
  return {
    get type() {
      return typeNow()
    },
    stop: async () => {
      if (recorder.state !== 'inactive') recorder.stop()
      await ended
    },
  }
}
export async function record(
  piece: (bytes: ArrayBuffer, extension: string) => void,
  over: () => void,
): Promise<VoiceRecording> {
  let handed = Promise.resolve()
  const microphone = await listen((blob, type) => {
    handed = handed.then(async () => piece(await blob.arrayBuffer(), extensionOf(type)))
  }, over)
  return { stop: () => microphone.stop().finally(() => handed) }
}
