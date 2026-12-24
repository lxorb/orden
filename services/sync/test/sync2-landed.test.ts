import { expect, test } from 'vitest'
import { syncUpdate } from '@orden/rooms'
import * as Y from 'yjs'
import app from '../src'
import { roomNews } from '@orden/sync-core'
import { type Device, engineSpace, kit } from './engine-kit'
import { join } from './room'

interface Doc {
  hasPending: boolean
  whole(): Uint8Array
  confirmedSv(): Uint8Array
  acked(seq: number, sv: Uint8Array, gone?: Uint8Array): void
}
const { at } = engineSpace()
const START = 'one\n\nmiddle\n\nlast\n'
const LANDED = 'one\n\nmiddle\n\nTWO WORDS\n\nlast\n'
const HALF = LANDED.replace('TWO WORDS', 'WORDS')
type One = Device & { net: { down: boolean } }
async function device(name: string, files: Record<string, string> = {}): Promise<One> {
  const kitted = await kit()
  const net = { down: false }
  const made = await kitted.testDevice({
    fetch: async (request) => {
      if (net.down && request.url.endsWith('/v2/docs/push')) throw new TypeError('no way out')
      return await app.fetch(request, at.env)
    },
    token: at.token,
    name,
    files,
  })
  const { core } = made.engine
  core.addSpace(at.space, made.root, 'owner')
  await core.commit()
  await kitted.firstPass(core, core.spaces.get(at.space), null)
  await at.rooms.settle()
  return { ...made, net }
}
async function pass(...them: One[]) {
  for (const one of them) {
    await one.engine.pass(at.space)
    await at.rooms.settle()
  }
}
async function writes(one: One, text: string) {
  await one.disk.typed(`${one.root}/Plan.md`, text)
  await one.engine.foreign(`${one.root}/Plan.md`)
}
const reads = (one: One) => one.disk.files.get(`${one.root}/Plan.md`)
async function three() {
  const [a, b] = [await device('a', { 'Plan.md': START }), await device('b')]
  await pass(a, b, a, b)
  const { id } = at.env.db.prepare("select id from notes where path = 'Plan.md'").get() as { id: string }
  const { room, state } = at.rooms.of(id)
  const socket = await join(room, { id, spaceId: at.space, who: 'a', device: 'a' })
  const core = a.engine.core as unknown as {
    use<T>(work: () => Promise<T>): Promise<T>
    doc(id: string): Promise<Doc>
  }
  const sends = async () => {
    const doc = await core.use(() => core.doc(id))
    const typed = Y.convertUpdateFormatV2ToV1(Y.diffUpdateV2(doc.whole(), doc.confirmedSv()))
    await room.webSocketMessage(socket as never, syncUpdate(typed).slice().buffer)
    await state.idle()
    await at.rooms.settle()
    return doc
  }
  const news = () => socket.take().map((one) => roomNews(one))
  return { a, b, sends, news }
}
test('words the account took without the device hearing it stay once when somebody changes them meanwhile', async () => {
  const { a, b, sends } = await three()
  a.net.down = true
  await writes(a, LANDED)
  await pass(a).catch(() => undefined)
  expect((await sends()).hasPending).toBe(true)
  await pass(b)
  await writes(b, HALF)
  await pass(b)
  a.net.down = false
  await pass(a, b, a, b)
  expect([reads(a), reads(b)]).toEqual([HALF, HALF])
})
test.each([
  ['midle', 'centre'],
  ['midle', ''],
  ['muddle', 'centre'],
])(
  'a word made %s that landed unheard and was then made "%s" elsewhere stays what it was made last',
  async (cured, other) => {
    const { a, b, sends } = await three()
    a.net.down = true
    await writes(a, START.replace('middle', cured))
    await pass(a).catch(() => undefined)
    expect((await sends()).hasPending).toBe(true)
    await pass(b)
    expect(reads(b)).toBe(START.replace('middle', cured))
    await writes(b, START.replace('middle', other))
    await pass(b)
    a.net.down = false
    await pass(a, b, a, b)
    const right = START.replace('middle', other)
    expect([reads(a), reads(b)]).toEqual([right, right])
  },
)
test('a deletion counts as stored only once an ack names it', async () => {
  const { a, sends, news } = await three()
  a.net.down = true
  await writes(a, START.replace('middle', ''))
  const doc = await sends()
  doc.acked(9, doc.confirmedSv(), Y.encodeStateAsUpdateV2(new Y.Doc()))
  expect(doc.hasPending).toBe(true)
  const after = news()
    .filter((one) => one?.t === 'ack')
    .at(-1)
  if (after?.t !== 'ack') throw new Error('no ack')
  doc.acked(after.seq, after.sv, after.gone)
  expect(doc.hasPending).toBe(false)
})
