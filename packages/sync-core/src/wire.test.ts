import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { isName } from './api'
import {
  ackFrame,
  epochFrame,
  feedPageOf,
  heldName,
  frame,
  type Framed,
  isEntryId,
  keepRequestOf,
  opOf,
  opsRequestOf,
  opsResponseOf,
  OPS_BATCH,
  pullRequestOf,
  pullResponseOf,
  pushRequestOf,
  pushResponseOf,
  PUSH_BATCH,
  roomNews,
  unframe,
} from './wire'

const bytes = (...values: number[]) => new Uint8Array(values)
describe('the envelope', () => {
  test('carries JSON and bytes, and gives back both', () => {
    const value = { docs: [{ id: 'a', epoch: 1, sv: bytes(1, 2, 3) }], note: 'ünïcødé 😀' }
    expect(unframe(frame(value))).toEqual(value)
  })
  test('costs a few bytes a part, not a third of each', () => {
    const update = new Uint8Array(3000).fill(7)
    const framed = frame({ update })
    expect(framed.length).toBeLessThan(update.length + 40)
  })
  test('drops a key whose value is undefined, as JSON would', () => {
    expect(unframe(frame({ a: 1, b: undefined }))).toEqual({ a: 1 })
  })
  test('refuses what is not an envelope', () => {
    expect(unframe(bytes())).toBeNull()
    expect(unframe(bytes(2, 0, 0, 0, 0))).toBeNull()
    expect(unframe(bytes(1, 0, 0, 0, 9, 123))).toBeNull()
    const good = frame({ sv: bytes(1) })
    expect(unframe(good.subarray(0, good.length - 1))).toBeNull()
    expect(unframe(new Uint8Array([...good, 0]))).toBeNull()
  })
  test('a reference to a part there is not reads as nothing', () => {
    const header = new TextEncoder().encode(JSON.stringify({ sv: { $part: 4 } }))
    const body = new Uint8Array(1 + 4 + header.length + 4)
    const view = new DataView(body.buffer)
    body[0] = 1
    view.setUint32(1, header.length)
    body.set(header, 5)
    view.setUint32(5 + header.length, 0)
    expect(unframe(body)).toEqual({ sv: undefined })
    expect(pullRequestOf({ docs: [unframe(body)] })).toBeNull()
  })
  const framed: fc.Arbitrary<Framed> = fc.letrec<{ value: Framed }>((tie) => ({
    value: fc.oneof(
      { depthSize: 'small' },
      fc.string(),
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.uint8Array({ maxLength: 64 }),
      fc.array(tie('value'), { maxLength: 4 }),
      fc.dictionary(
        fc.string().filter((key) => key !== '$part' && key !== '__proto__'),
        tie('value'),
        { maxKeys: 4 },
      ),
    ),
  })).value
  test('property: frame then unframe is the value', () => {
    fc.assert(
      fc.property(framed, (value) => {
        expect(unframe(frame(value))).toEqual(value)
      }),
      { numRuns: 1000 },
    )
  })
  test('property: any bytes at all are read or refused, never thrown on', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), (input) => {
        expect(() => unframe(input)).not.toThrow()
        expect(() => roomNews(input)).not.toThrow()
      }),
      { numRuns: 2000 },
    )
  })
})
describe("the room's v2 messages", () => {
  test('an ACK carries its version, its state vector and what is gone, and each side reads one without the last', () => {
    const doc = new Y.Doc()
    doc.getText('t').insert(0, 'words')
    doc.getText('t').delete(1, 2)
    const sv = Y.encodeStateVector(doc)
    const gone = Y.encodeStateAsUpdateV2(doc, sv)
    expect(roomNews(ackFrame(41, sv, gone))).toEqual({ t: 'ack', seq: 41, sv, gone })
    expect(roomNews(ackFrame(2 ** 40, sv))).toEqual({ t: 'ack', seq: 2 ** 40, sv })
    const asBefore = ackFrame(41, sv, gone).slice(9)
    expect(Y.decodeStateVector(asBefore)).toEqual(Y.decodeStateVector(sv))
    expect(Y.diffUpdateV2(Y.encodeStateAsUpdateV2(doc), asBefore)).toEqual(gone)
    expect(roomNews(bytes(100, 1, 2))).toBeNull()
  })
  test('an EPOCH carries the epoch and its base', () => {
    expect(roomNews(epochFrame(3, 'abc'))).toEqual({ t: 'epoch', epoch: 3, epochBase: 'abc' })
  })
  test('a y-protocols message is neither', () => {
    expect(roomNews(bytes(0, 0, 1, 0))).toBeNull()
    expect(roomNews(bytes(1, 5))).toBeNull()
    expect(roomNews(bytes(101, 123))).toBeNull()
  })
})
describe('entry ids', () => {
  const UNSAFE = ['../../Private/AGENTS.md', '..', 'a..b', 'a/b', 'a\\b', 'a\u0000b', 'a\nb']
  test('what devices and the account make are ids; a path is not', () => {
    const made = ['0f3a9c11aa22bb33cc44dd55ee66ff00', 'c81e728d-9d4c-4f6b-a1b2-3c4d5e6f7a8b', 'E']
    for (const id of made) expect(isEntryId(id)).toBe(true)
    for (const id of UNSAFE) expect(isEntryId(id)).toBe(false)
  })
  test('nothing new may be made under one', () => {
    for (const id of UNSAFE) {
      expect(opOf({ op: 'o', seen: 0, t: 'mkdir', id, parent: null, name: 'a' })).toBeNull()
      const create = { op: 'o', seen: 0, t: 'create', id, kind: 'note', parent: null, name: 'a.md' }
      expect(opOf(create)).toBeNull()
    }
  })
  test('one the account already holds can still be moved off and deleted', () => {
    const id = '../../Private/AGENTS.md'
    expect(opOf({ op: 'o', seen: 0, t: 'delete', id })).toMatchObject({ t: 'delete', id })
    expect(opOf({ op: 'o', seen: 0, t: 'rename', id, name: 'b.md' })).toMatchObject({ id })
  })
  test('the feed leaves one out and reads the rest of its page', () => {
    const item = (id: string, parent: string | null = null) => ({
      id,
      kind: 'note',
      parent,
      name: 'a.md',
      deleted: false,
      seq: 1,
      hash: '',
      size: 0,
      by: '',
      at: 0,
    })
    const page = feedPageOf({
      items: [item('../../x'), item('kept'), item('under', '../../x')],
      cursor: 3,
      more: false,
    })
    expect(page?.items.map((one) => one.id)).toEqual(['kept'])
    expect(page?.cursor).toBe(3)
  })
  test('its delete still reaches a device that took it in before', () => {
    const gone = {
      id: '../../x',
      kind: 'note',
      parent: null,
      name: 'a.md',
      deleted: true,
      seq: 1,
      hash: '',
      size: 0,
      by: '',
      at: 0,
    }
    const page = feedPageOf({ items: [gone], cursor: 1, more: false })
    expect(page?.items.map((one) => one.id)).toEqual(['../../x'])
  })
  test('a name no disk holds is read under one it can, and the page still reads', () => {
    const item = (id: string, name: string, deleted = false) => ({
      id,
      kind: 'note',
      parent: null,
      name,
      deleted,
      seq: 1,
      hash: '',
      size: 0,
      by: '',
      at: 0,
    })
    const page = feedPageOf({
      items: [item('a', `${'x'.repeat(300)}.md`), item('b', '..'), item('c', 'kept.md')],
      cursor: 3,
      more: false,
    })
    expect(page?.items.map((one) => one.id)).toEqual(['a', 'b', 'c'])
    expect(page?.items[0]?.name).toBe(`${'x'.repeat(252)}.md`)
    expect(page?.items[1]?.name).toBe('__')
    expect(page?.cursor).toBe(3)
    const gone = feedPageOf({ items: [item('a', '..', true)], cursor: 1, more: false })
    expect(gone?.items[0]).toMatchObject({ id: 'a', name: '__', deleted: true })
  })
  test('a name that is one stays as it is', () => {
    for (const name of ['Plan.md', 'x'.repeat(255), '...', 'a b']) expect(heldName(name)).toBe(name)
    expect(heldName('')).toBe('_')
    expect(heldName('.')).toBe('_')
    expect(heldName('a/b\u0000c')).toBe('a_b_c')
  })
  test('an answer to an op naming a note no disk holds is read under the feed’s name for it', () => {
    const long = `${'x'.repeat(300)}.md`
    const id = 'a'.repeat(32)
    const read = opsResponseOf({
      results: [{ op: 'p1', ok: true, id, parent: null, name: long }],
      cursor: 1,
    })
    expect(read?.results[0]).toEqual({ op: 'p1', ok: true, id, parent: null, name: heldName(long) })
  })
})
describe('names', () => {
  test('anything a platform might refuse is still a name; a slash and the dots are not', () => {
    for (const name of ['Plan.md', 'CON', 'a:b', 'trailing.', 'x'.repeat(255), '日本語.md']) {
      expect(isName(name)).toBe(true)
    }
    for (const name of ['', '.', '..', 'a/b', 'a\u0000b', 'x'.repeat(256), 3, null]) {
      expect(isName(name)).toBe(false)
    }
  })
})
describe('tree ops', () => {
  test('every op reads back as itself', () => {
    const ops = [
      { op: '1', t: 'mkdir', id: 'f', parent: null, name: 'Work', seen: 0 },
      {
        op: '2',
        t: 'create',
        id: 'n',
        kind: 'note',
        parent: 'f',
        name: 'Plan.md',
        seen: 3,
        mergeable: { text: '' },
      },
      {
        op: '3',
        t: 'create',
        id: 'p',
        kind: 'file',
        parent: null,
        name: 'a.png',
        hash: 'h',
        seen: 3,
      },
      { op: '4', t: 'rename', id: 'n', name: 'Other.md', seen: 4 },
      { op: '5', t: 'move', id: 'n', parent: null, seen: 4 },
      { op: '6', t: 'move', id: 'n', parent: 'f', name: 'Again.md', seen: 4 },
      { op: '7', t: 'delete', id: 'n', seen: 5 },
      { op: '8', t: 'restore', id: 'n', seen: 6 },
    ]
    for (const op of ops) expect(opOf(op)).toEqual(op)
    expect(opsRequestOf({ ops })).toEqual({ ops })
  })
  test('a malformed op, a folder made by create, or a batch too long is refused', () => {
    expect(opOf({ op: '1', t: 'mkdir', id: 'f', parent: null, name: 'a/b', seen: 0 })).toBeNull()
    expect(opOf({ op: '1', t: 'create', id: 'f', kind: 'folder', parent: null, name: 'F', seen: 0 })).toBeNull()
    expect(opOf({ op: '1', t: 'delete', id: 'f', seen: -1 })).toBeNull()
    expect(opOf({ op: '1', t: 'explode', id: 'f', seen: 0 })).toBeNull()
    expect(opOf({ op: '', t: 'delete', id: 'f', seen: 0 })).toBeNull()
    const one = { op: '1', t: 'delete', id: 'f', seen: 0 }
    expect(opsRequestOf({ ops: Array.from({ length: OPS_BATCH + 1 }, () => one) })).toBeNull()
  })
  test('the answers read back as themselves', () => {
    const answer = {
      results: [
        { op: '1', ok: true },
        { op: '2', ok: true, id: 'n', parent: null, name: 'Plan 2.md' },
        { op: '3', merged: 'day' },
        { op: '4', refused: 'edited' },
      ],
      cursor: 12,
    }
    expect(opsResponseOf(answer)).toEqual(answer)
    expect(opsResponseOf({ results: [{ op: '1', refused: 'nope' }], cursor: 1 })).toBeNull()
  })
})
describe('the feed', () => {
  test('a page reads back as itself, optional fields and all', () => {
    const page = {
      items: [
        {
          id: 'n',
          kind: 'note',
          parent: null,
          name: 'Plan.md',
          deleted: false,
          seq: 4,
          docSeq: 4,
          epoch: 1,
          epochBase: 'abc',
          hash: 'h',
          size: 10,
          by: 'laptop',
          at: 1,
        },
        {
          id: 'f',
          kind: 'folder',
          parent: null,
          name: 'Work',
          deleted: true,
          seq: 5,
          hash: '',
          size: 0,
          by: 'phone',
          at: 2,
        },
      ],
      cursor: 5,
      more: false,
    }
    expect(feedPageOf(page)).toEqual(page)
    expect(feedPageOf({ ...page, more: 'no' })).toBeNull()
    expect(feedPageOf({ ...page, order: true, index: true })).toEqual({
      ...page,
      order: true,
      index: true,
    })
    expect(feedPageOf({ ...page, index: 'yes' })).toEqual(page)
    expect(feedPageOf({ ...page, device: 'laptop' })).toEqual({ ...page, device: 'laptop' })
    expect(feedPageOf({ ...page, device: 7 })).toEqual(page)
  })
  test("a page says it marks the viewer's own items, and an item says it is the viewer's own, only as true (#2475)", () => {
    const link = {
      id: 'u',
      kind: 'url',
      parent: null,
      name: 'Docs.url',
      deleted: false,
      seq: 3,
      hash: '',
      size: 0,
      by: 'laptop',
      at: 1,
    }
    const page = { items: [{ ...link, own: true }], cursor: 3, more: false, owns: true }
    expect(feedPageOf(page)).toEqual(page)
    expect(feedPageOf(JSON.parse(JSON.stringify(page)))).toEqual(page)
    for (const said of [false, 'true', 1, null, {}]) {
      const read = feedPageOf({ items: [{ ...link, own: said }], cursor: 3, more: false, owns: said })
      expect(read).toEqual({ items: [link], cursor: 3, more: false })
      expect(read && 'owns' in read).toBe(false)
      expect(read?.items[0] && 'own' in read.items[0]).toBe(false)
    }
    const note = { ...link, id: 'n', kind: 'note', name: 'Plan.md', own: true }
    expect(feedPageOf({ items: [note], cursor: 3, more: false })?.items[0]?.own).toBe(true)
  })
})
describe('documents', () => {
  test('a pull and its answers survive the envelope', () => {
    const request = { docs: [{ id: 'n', epoch: 1, sv: bytes(0) }] }
    expect(pullRequestOf(unframe(frame(request)))).toEqual(request)
    const response = {
      docs: [
        { id: 'n', update: bytes(1, 2), seq: 7 },
        { id: 'm', epoch: 2, epochBase: 'hash' },
        { id: 'o', refused: 'gone' },
      ],
    }
    expect(pullResponseOf(unframe(frame(response)))).toEqual(response)
  })
  test('a push and its answers survive the envelope', () => {
    const request = {
      docs: [
        { id: 'n', push: 'p1', epoch: 1, seq: 3, base: bytes(0), update: bytes(1), at: 5 },
        { id: 'm', push: 'p2', epoch: 1, seq: 0, base: bytes(2), update: bytes(3), at: 6 },
      ],
    }
    expect(pushRequestOf(unframe(frame(request)))).toEqual(request)
    const response = {
      docs: [
        { id: 'n', ok: true, seq: 4, sv: bytes(1) },
        { id: 'm', moved: bytes(2), seq: 9, sv: bytes(3), at: 12 },
        { id: 'o', epoch: 2 },
        { id: 'p', refused: 'large' },
      ],
    }
    expect(pushResponseOf(unframe(frame(response)))).toEqual(response)
  })
  test('bytes where bytes belong, and no more documents than a batch', () => {
    expect(
      pushRequestOf({
        docs: [{ id: 'n', push: 'p', epoch: 1, seq: 1, base: 'AA==', update: bytes(1), at: 5 }],
      }),
    ).toBeNull()
    expect(pushRequestOf({ docs: [{ id: 'n', epoch: 1, base: bytes(0), update: bytes(1), at: 5 }] })).toBeNull()
    const one = { id: 'n', push: 'p', epoch: 1, seq: 1, base: bytes(0), update: bytes(1), at: 5 }
    expect(pushRequestOf({ docs: Array.from({ length: PUSH_BATCH + 1 }, () => one) })).toBeNull()
  })
  test('keep and snapshot', () => {
    expect(keepRequestOf({ id: 'n', text: 'words', device: 'laptop' })).toEqual({
      id: 'n',
      text: 'words',
      device: 'laptop',
    })
    expect(keepRequestOf({ id: 'n', text: 3, device: 'laptop' })).toBeNull()
  })
})
