import { expect, test, vi } from 'vitest'
import { TEXT } from '@orden/rooms'
import { frame, type PullResponse, type PushResponse } from '@orden/sync-core'
import * as Y from 'yjs'
import worker from '../src'
import { sha256 } from '../src/sync-server/src/crypto'
import { askRoom } from '../src/sync-server-engine/src/rooms'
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
async function done(id: string, ops: object[]) {
  const { cursor } = at.env.db.prepare('select max(seq) as cursor from notes').get() as { cursor: number }
  for (const [n, op] of ops.entries()) {
    const body = { ops: [{ op: `o${n}`, seen: cursor + 10, id, ...op }] }
    const { json } = await call(at.env, `/v2/spaces/${at.space}/ops`, { token: at.token, body })
    expect(json).toMatchObject({ results: [{ ok: true }] })
  }
}
const daily = async () => {
  const jobs: Promise<unknown>[] = []
  worker.scheduled({ cron: '0 3 * * *' } as ScheduledEvent, at.env, {
    waitUntil: (job: Promise<unknown>) => jobs.push(job),
  } as unknown as ExecutionContext)
  await Promise.all(jobs)
  await at.rooms.settle()
}
const renamed = [
  { t: 'rename', name: 'Other.md' },
  { t: 'rename', name: 'Plan.md' },
]
async function begunEmpty(): Promise<{ doc: Y.Doc; hurt: Row }> {
  const made = await call(at.env, `/v1/spaces/${at.space}/notes`, {
    token: at.token,
    body: { path: 'Plan.md', content: '' },
  })
  expect(made.status).toBe(201)
  await call(at.env, `/v2/spaces/${at.space}/prepare`, { token: at.token, method: 'POST' })
  at.env.db.prepare('update notes set epoch = 2').run()
  const doc = new Y.Doc()
  await askRoom(at.env, { ...row(), space_id: at.space, path: 'Plan.md' }, 'pull', frame({}))
  await at.env.NOTES.put(`spaces/${at.space}/${row().id}`, FILE)
  at.env.db.prepare('update notes set hash = ?, size = ?').run(await sha256(FILE), FILE.length)
  await at.rooms.settle()
  const hurt = row()
  expect(hurt).toMatchObject({ epoch: 2, version: 1, epoch_base: expect.stringMatching(/^e3b0c442/) as string })
  return { doc, hurt }
}
async function changed(doc: Y.Doc, push: string, change: (text: Y.Text) => void) {
  const { id, epoch } = row()
  const seq = await pulled(doc, row())
  const base = Y.encodeStateVector(doc)
  change(doc.getText(TEXT))
  const update = Y.encodeStateAsUpdateV2(doc, base)
  const docs = [{ id, push, epoch, seq, base, update, at: 1 }]
  const { value } = await framed<PushResponse>(at.env, '/v2/docs/push', at.token, { docs })
  expect(value.docs[0]).toMatchObject({ ok: true })
}
const cleared = (text: Y.Text) => text.delete(0, text.length)
test.each<[string, string, string, object[]]>([
  ['nobody wrote in', '', FILE, []],
  ['somebody wrote in just now', 'typed\n', `${FILE}\ntyped\n`, []],
  ['it was renamed since', '', FILE, renamed],
  ['it was deleted and came back', '', FILE, [{ t: 'delete' }, { t: 'restore' }]],
])('a note that began empty before its file was stored gets the file, when %s', async (_when, typed, whole, ops) => {
  const { doc, hurt } = await begunEmpty()
  const there = await device('there')
  await passed(there)
  expect(shown(there) ?? '').toBe('')
  if (typed) await changed(doc, 'p1', (text) => text.insert(0, typed))
  await done(hurt.id, ops)
  const { version } = row()
  restarted(hurt.id)
  await daily()
  expect(row().version).toBeGreaterThan(version)
  const { version: healed } = row()
  restarted(hurt.id)
  const asked = vi.spyOn(at.rooms.of(hurt.id).room, 'fetch')
  await daily()
  expect(asked).not.toHaveBeenCalled()
  const fresh = await device('new')
  await passed(there, fresh)
  expect([shown(there), shown(fresh)]).toEqual([whole, whole])
  expect(await (await at.env.NOTES.get(`spaces/${at.space}/${hurt.id}`))?.text()).toBe(whole)
  expect(row()).toMatchObject({ epoch: 2, version: healed })
  await changed(doc, 'p2', cleared)
  await at.rooms.settle()
  restarted(hurt.id)
  await passed(there, fresh)
  expect([shown(there), shown(fresh)]).toEqual(['', ''])
})
test('what somebody wrote and took out again stays out, also where the room stopped before it heard that it was saved', async () => {
  const { doc, hurt } = await begunEmpty()
  await changed(doc, 'p1', (text) => text.insert(0, 'typed'))
  const { storage } = at.rooms.of(hurt.id).state
  const put = storage.put.bind(storage)
  let heard = structuredClone(await storage.get('note'))
  const kept = vi.spyOn(storage, 'put').mockImplementation((key, value) => {
    if (key === 'note' && row().version === hurt.version) heard = structuredClone(value)
    return put(key, value)
  })
  await at.rooms.settle()
  kept.mockRestore()
  expect(row().version).toBe(hurt.version + 1)
  await changed(doc, 'p2', cleared)
  await storage.put('note', heard)
  restarted(hurt.id)
  await pulled(doc, row())
  await at.rooms.settle()
  const there = await device('there')
  await passed(there)
  expect(shown(there) ?? '').toBe('')
})
