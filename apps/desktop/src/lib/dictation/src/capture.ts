import { quietly } from '../../platform/src/api'
import { closeMicrophone, openMicrophone } from './recorder/microphone'
import { RATE, resampled } from './recorder/wav'

const BLOCK = 2048
const MOST = RATE * 300
export async function capture(heard: (sound: Float32Array) => void, over: () => void): Promise<() => void> {
  const stream = await openMicrophone(over)
  try {
    return await listening(stream, heard, over)
  } catch (error) {
    closeMicrophone(stream)
    throw error
  }
}
function contextAtRate(): AudioContext {
  try {
    return new AudioContext({ sampleRate: RATE })
  } catch (error: unknown) {
    quietly(error)
    return new AudioContext()
  }
}
async function listening(
  stream: MediaStream,
  heard: (sound: Float32Array) => void,
  over: () => void,
): Promise<() => void> {
  const context = contextAtRate()
  /* eslint-disable @typescript-eslint/no-deprecated -- the script processor, above */
  const source = context.createMediaStreamSource(stream)
  const processor = context.createScriptProcessor(BLOCK, 1, 1)
  const mute = context.createGain()
  mute.gain.value = 0
  let store = new Float32Array(RATE * 10)
  let length = 0
  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    const block = resampled(event.inputBuffer.getChannelData(0), context.sampleRate, RATE)
    if (length + block.length > MOST) {
      processor.onaudioprocess = null
      over()
      return
    }
    if (length + block.length > store.length) {
      const grown = new Float32Array(Math.min(MOST, store.length * 2))
      grown.set(store)
      store = grown
    }
    store.set(block, length)
    length += block.length
    heard(store.subarray(0, length))
  }
  source.connect(processor)
  processor.connect(mute)
  mute.connect(context.destination)
  if (context.state === 'suspended') await context.resume().catch(quietly)
  return () => {
    processor.onaudioprocess = null
    for (const node of [source, processor, mute]) node.disconnect()
    closeMicrophone(stream)
    void context.close().catch(quietly)
  }
  /* eslint-enable @typescript-eslint/no-deprecated */
}
