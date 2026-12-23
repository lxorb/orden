import { bestContainer, extensionOf } from './container'

const HANDOVER = 5_000
const PATIENCE = 20_000
export function closeMicrophone(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop()
}
export async function openMicrophone(): Promise<MediaStream> {
  const opening = navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  let ran = 0
  const gaveUp = new Promise<never>((_resolve, reject) => {
    ran = window.setTimeout(() => {
      reject(new Error('That microphone could not be opened.'))
      opening.then(closeMicrophone, () => undefined)
    }, PATIENCE)
  })
  try {
    return await Promise.race([opening, gaveUp])
  } finally {
    window.clearTimeout(ran)
  }
}
export const MOST_BYTES = 24 * 1024 * 1024
export interface Microphone {
  readonly type: string
  stop(): Promise<void>
}
type Hand = (blob: Blob, type: string) => void
export async function listen(piece: Hand, full?: () => void): Promise<Microphone> {
  const type = bestContainer()
  if (type === null) throw new Error('this build cannot record')
  const stream = await openMicrophone()
  try {
    return listening(stream, type, piece, full)
  } catch (error) {
    closeMicrophone(stream)
    throw error
  }
}
function listening(stream: MediaStream, type: string, piece: Hand, full?: () => void): Microphone {
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {})
  const typeNow = () => recorder.mimeType || type || 'audio/webm'
  let held = 0
  let over = false
  recorder.ondataavailable = ({ data }) => {
    if (!data.size || over) return
    over = held + data.size > MOST_BYTES
    if (over) {
      full?.()
      return
    }
    held += data.size
    piece(data, typeNow())
  }
  recorder.start(HANDOVER)
  return {
    get type() {
      return typeNow()
    },
    stop: async () => {
      try {
        if (recorder.state !== 'inactive')
          await new Promise<void>((done) => {
            recorder.onstop = () => done()
            recorder.stop()
          })
      } finally {
        closeMicrophone(stream)
      }
    },
  }
}
export interface Recording {
  readonly extension: string
  stop(): Promise<{ bytes: ArrayBuffer; seconds: number }>
}
export async function record(): Promise<Recording> {
  const chunks: Blob[] = []
  const microphone = await listen((piece) => void chunks.push(piece))
  const started = performance.now()
  return {
    get extension() {
      return extensionOf(microphone.type)
    },
    stop: async () => {
      await microphone.stop()
      const bytes = await new Blob(chunks, { type: microphone.type }).arrayBuffer()
      return { bytes, seconds: (performance.now() - started) / 1000 }
    },
  }
}
