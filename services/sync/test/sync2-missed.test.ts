import { expect, test } from 'vitest'
import { TEXT } from '@orden/rooms'
import type { PullResponse, PushResponse } from '@orden/sync-core'
import * as Y from 'yjs'
import worker from '../src'
import { NoteRoom } from '../src/sync-server-engine/src/rooms/room'
import { call } from './harness'
import { engineSpace } from './engine-kit'
import { framed } from './sync2'

const { at, device, passed } = engineSpace()
const FILE = 'the words of the file'
interface Row {
  id: string
  epoch: number
  epoch_base: string
  version: number
}
const row = () => at.env.db.prepare("select * from notes where path = 'Plan.md'").get() as Row
async function pulled(doc: Y.Doc, { id, epoch }: Row) {
  const docs = [{ id, epoch, sv: Y.encodeStateVector(doc) }]
  const { value } = await framed<PullResponse>(at.env, '/v2/docs/pull', at.token, { docs })
  const [one] = value.docs
  if (!one || !('update' in one)) throw new Error('nothing was pulled')
  Y.applyUpdateV2(doc, one.update)
  return one.seq
}
function restarted(id: string) {
  const { state } = at.rooms.of(id)
  const rooms = at.rooms.all() as Map<string, { room: NoteRoom; state: typeof state }>
  rooms.set(id, { state, room: new NoteRoom(state as unknown as DurableObjectState, at.env) })
}
const shown = (one: Awaited<ReturnType<typeof device>>) => one.disk.files.get(`${one.root}/Plan.md`)
test.each([
  ['nobody wrote in', '', FILE],
  ['somebody wrote in just now', 'typed\n', `${FILE}\ntyped\n`],
])('a note that began empty before its file was stored gets the file, when %s', async (_when, typed, whole) => {
  const made = await call(at.env, `/v1/spaces/${at.space}/notes`, {
    token: at.token,
    body: { path: 'Plan.md', content: FILE },
  })
  expect(made.status).toBe(201)
  await call(at.env, `/v2/spaces/${at.space}/prepare`, { token: at.token, method: 'POST' })
  const get = at.env.NOTES.get.bind(at.env.NOTES)
  at.env.NOTES.get = () => Promise.resolve(null)
  const doc = new Y.Doc()
  await pulled(doc, row()).catch(() => 0)
  at.env.NOTES.get = get
  await at.rooms.settle()
  const hurt = row()
  expect(hurt).toMatchObject({ epoch: 2, version: 1, epoch_base: expect.stringMatching(/^e3b0c442/) as string })
  const there = await device('there')
  await passed(there)
  expect(shown(there) ?? '').toBe('')
  if (typed) {
    const seq = await pulled(doc, hurt)
    const base = Y.encodeStateVector(doc)
    doc.getText(TEXT).insert(0, typed)
    const update = Y.encodeStateAsUpdateV2(doc, base)
    const docs = [{ id: hurt.id, push: 'p1', epoch: hurt.epoch, seq, base, update, at: 1 }]
    const { value } = await framed<PushResponse>(at.env, '/v2/docs/push', at.token, { docs })
    expect(value.docs[0]).toMatchObject({ ok: true })
  }
  restarted(hurt.id)
  const jobs: Promise<unknown>[] = []
  worker.scheduled({ cron: '0 3 * * *' } as ScheduledEvent, at.env, {
    waitUntil: (job: Promise<unknown>) => jobs.push(job),
  } as unknown as ExecutionContext)
  await Promise.all(jobs)
  restarted(hurt.id)
  await at.rooms.settle()
  const fresh = await device('new')
  await passed(there, fresh)
  expect([shown(there), shown(fresh)]).toEqual([whole, whole])
  expect(await (await get(`spaces/${at.space}/${hurt.id}`))?.text()).toBe(whole)
  expect(row()).toMatchObject({ epoch: 2, version: typed ? 3 : 2 })
})
