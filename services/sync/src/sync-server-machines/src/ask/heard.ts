import { base64Of, type Env, isObject } from '../../../sync-server/src/api'

const OPENAI = 'https://api.openai.com'
const TRANSCRIBERS = ['gpt-transcribe', 'gpt-4o-mini-transcribe', 'whisper-1'] as const
const WHISPERS = ['@cf/openai/whisper-large-v3-turbo', '@cf/openai/whisper'] as const
export const PIECE_SECONDS = 120
const BYTES_A_SECOND = 32_000
function secondsIn(audio: ArrayBuffer): number {
  const bytes = new Uint8Array(audio)
  if (bytes.length < 44) return bytes.length / BYTES_A_SECOND
  const view = new DataView(audio)
  const riff = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0)
  const wave = String.fromCharCode(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0, bytes[11] ?? 0)
  if (riff !== 'RIFF' || wave !== 'WAVE') return bytes.length / BYTES_A_SECOND
  const rate = view.getUint32(28, true)
  if (!rate) return bytes.length / BYTES_A_SECOND
  return (bytes.length - 44) / rate
}
export function shortEnough(audio: ArrayBuffer, longest: number): boolean {
  return secondsIn(audio) <= longest
}
function textIn(answer: unknown, field: string): string {
  const said = isObject(answer) ? answer[field] : null
  return typeof said === 'string' ? said.trim() : ''
}
function languageIn(answer: unknown): string {
  return textIn(isObject(answer) && answer.transcription_info, 'language').slice(0, 20)
}
export async function heard(env: Env, audio: ArrayBuffer, key: string | null, like = ''): Promise<Heard | null> {
  const near = await whisperHeard(env, audio, like)
  if (near?.said || !key) return near
  return (await openAiHeard(audio, key, like)) ?? near
}
export interface Heard {
  said: string | null
  language: string
}
const SILENCE: Heard = { said: null, language: '' }
async function openAiHeard(audio: ArrayBuffer, key: string, like = ''): Promise<Heard | null> {
  let answer: Heard | null = null
  for (const model of TRANSCRIBERS) {
    const form = new FormData()
    form.append('file', new Blob([audio], { type: 'audio/wav' }), 'said.wav')
    form.append('model', model)
    form.append('response_format', 'text')
    if (like) form.append('prompt', like)
    const said = await fetch(`${OPENAI}/v1/audio/transcriptions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: form,
    })
      .then(async (answered) => (answered.ok ? (await answered.text()).trim() : null))
      .catch(() => null)
    if (said) return { said, language: '' }
    if (said === '') answer = SILENCE
  }
  return answer
}
async function whisperHeard(env: Env, audio: ArrayBuffer, like = ''): Promise<Heard | null> {
  const ai = env.AI
  if (!ai) return null
  let near: Heard | null = null
  for (const model of WHISPERS) {
    const input =
      model === '@cf/openai/whisper-large-v3-turbo'
        ? { audio: base64Of(new Uint8Array(audio)), ...(like ? { initial_prompt: like } : {}) }
        : { audio: [...new Uint8Array(audio)] }
    try {
      const answer = await ai.run(model, input)
      const said = textIn(answer, 'text')
      if (said) return { said, language: languageIn(answer) }
      if (isObject(answer) && typeof answer.text === 'string') near = SILENCE
    } catch {
      continue
    }
  }
  return near
}
