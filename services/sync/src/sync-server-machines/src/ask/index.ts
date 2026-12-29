import { Hono } from 'hono'
import {
  bytesAtMost,
  readBody,
  within,
  forgetKey,
  keyFor,
  mayStore,
  setKey,
  type App,
} from '../../../sync-server/src/api'
import { heard, PIECE_SECONDS, shortEnough } from './heard'

const MOST_WAV = 4 * 1024 * 1024
const MOST_KEY = 200
const MOST_LIKE = 300
export const ask = new Hono<App>()
ask.put('/key', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const given = body.text('key', MOST_KEY)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (given === undefined) return context.json({ error: 'send a key' }, 400)
  const state = await setKey(context.env, user.id, given)
  if (typeof state === 'string') {
    return context.json({ error: state }, mayStore(context.env) ? 400 : 503)
  }
  return context.json(state)
})
ask.delete('/key', async (context) => {
  return context.json(await forgetKey(context.env, context.get('user').id))
})
async function pieceIn(sent: Request, words: string): Promise<{ wav: ArrayBuffer | null; like: string }> {
  const wav = await bytesAtMost(sent, MOST_WAV)
  const type = sent.headers.get('content-type') ?? ''
  if (!wav || !type.startsWith('multipart/form-data')) return { wav, like: words }
  const form = await new Response(wav, { headers: { 'content-type': type } }).formData().catch(() => null)
  const [piece, like] = [form?.get('wav'), form?.get('like')]
  return {
    wav: piece instanceof Blob ? await piece.arrayBuffer() : new ArrayBuffer(0),
    like: typeof like === 'string' ? like : '',
  }
}
ask.post('/heard', async (context) => {
  const user = context.get('user')
  const untilTheNextAppRelease = context.req.query('like') ?? ''
  const { wav, like } = await pieceIn(context.req.raw, untilTheNextAppRelease)
  if (!wav) return context.json({ error: 'that is too much audio' }, 413)
  if (!wav.byteLength) return context.json({ error: 'send some audio' }, 400)
  if (!shortEnough(wav, PIECE_SECONDS)) return context.json({ error: 'that piece is too long' }, 413)
  if (!(await within(context.env, 'said', user.id))) {
    return context.json({ error: 'that is a lot of listening - try again later' }, 429)
  }
  const key = await keyFor(context.env, user.id)
  const answer = await heard(context.env, wav, key, like.slice(0, MOST_LIKE))
  return answer ? context.json(answer) : context.json({}, 503)
})
