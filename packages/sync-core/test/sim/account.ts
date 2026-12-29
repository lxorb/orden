import { createHash } from 'node:crypto'
import { TEXT } from '@orden/rooms'
import * as Y from 'yjs'
import { seedUpdate } from '../../src/seed'
import { aliasesIn, applyOp, contentChanged, type TreeState, treeState } from '../../src/tree'
import {
  FEED_PAGE,
  type FeedItem,
  frame,
  keepRequestOf,
  type OpResult,
  opsRequestOf,
  type PullAnswer,
  pullRequestOf,
  type PushAnswer,
  pushRequestOf,
  unframe,
} from '../../src/wire'
import type { AccountAdapter, AccountView, Route } from './adapters'
import type { Clock } from './network'

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')
export type Plant = 'delete-without-seen' | 'raced-pushes'
const RACES = 3
export interface Seeded {
  id: string
  name: string
  text: string
}
interface Document {
  doc: Y.Doc
  seq: number
  at: number
}
const DOCUMENTS = new Set(['note', 'canvas', 'pages', 'url'])
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export class ReferenceAccount implements AccountAdapter {
  readonly tree: TreeState
  private readonly docs = new Map<string, Document>()
  readonly fileHashes = new Map<string, string>()
  private readonly changedAt = new Map<string, number>()
  private readonly changedBy = new Map<string, string>()
  private readonly versions: string[] = []
  private readonly answered = new Map<string, PushAnswer>()
  private readonly raced = new Map<string, number>()
  private readonly makers = new Map<string, string>()
  told: NonNullable<AccountAdapter['told']> = () => undefined
  constructor(
    private readonly clock: Clock,
    seeded: readonly Seeded[],
    private readonly plant: Plant | null = null,
    private readonly person: (device: string) => string = () => '',
  ) {
    this.tree = treeState(
      seeded.map((note, index) => ({
        id: note.id,
        kind: 'note' as const,
        parent: null,
        name: note.name,
        deleted: false,
        seq: index + 1,
        docSeq: index + 1,
      })),
    )
    for (const note of seeded) {
      const doc = new Y.Doc()
      Y.applyUpdateV2(doc, seedUpdate(note.id, 1, note.text))
      this.docs.set(note.id, { doc, seq: 1, at: 0 })
    }
  }
  hiddenFrom(device: string, id: string): boolean {
    const maker = this.makers.get(id)
    return maker !== undefined && this.person(maker) !== this.person(device)
  }
  purge(id: string): void {
    this.tree.entries.delete(id)
    this.docs.delete(id)
  }
  private stamp(since: number, device: string) {
    if (this.tree.cursor > since) this.told((one) => one !== device)
    for (const entry of this.tree.entries.values()) {
      if (entry.seq <= since) continue
      this.changedAt.set(entry.id, this.clock.now)
      this.changedBy.set(entry.id, device)
    }
  }
  async handle(device: string, route: Route, body: Uint8Array): Promise<Uint8Array> {
    const value = unframe(body)
    const before = this.tree.cursor
    const answer = this.answer(device, route, value)
    this.stamp(before, device)
    return Promise.resolve(frame(answer))
  }
  private answer(device: string, route: Route, value: unknown) {
    switch (route) {
      case 'ops':
        return this.ops(device, value)
      case 'feed':
        return this.feed(device, value)
      case 'pull':
        return this.pull(device, value)
      case 'push':
        return this.push(device, value)
      case 'keep': {
        const request = keepRequestOf(value)
        if (!request) throw new Error('keep: not a request')
        this.versions.push(request.text)
        return { ok: true }
      }
    }
  }
  replaced(device: string, id: string, hash: string, base: string) {
    const now = this.fileHashes.get(id)
    if (now === undefined) return { gone: true as const }
    if (now !== base) return { moved: { hash: now, size: 0, at: this.changedAt.get(id) ?? 0 } }
    const before = this.tree.cursor
    this.fileHashes.set(id, hash)
    const seq = contentChanged(this.tree, id, device)
    this.stamp(before, device)
    return { ok: true as const, seq }
  }
  private hashOf(id: string): string | undefined {
    const text = this.docs.get(id)?.doc.getText(TEXT).toJSON()
    return text ? sha256(text) : this.fileHashes.get(id)
  }
  private ops(device: string, value: unknown) {
    const request = opsRequestOf(value)
    if (!request) throw new Error('ops: not a request')
    const results: OpResult[] = request.ops.map((op) => {
      const judged =
        this.plant === 'delete-without-seen' && op.t === 'delete' ? { ...op, seen: Number.MAX_SAFE_INTEGER } : op
      const result = applyOp(this.tree, judged, {
        role: 'owner',
        device,
        hashOf: (id) => this.hashOf(id),
        hidden: (id) => this.hiddenFrom(device, id),
      })
      if (op.t === 'create' && op.kind === 'file' && op.hash && 'id' in result) this.fileHashes.set(op.id, op.hash)
      if (op.t === 'create' && op.kind === 'url' && 'id' in result && !this.makers.has(op.id)) {
        this.makers.set(op.id, device)
      }
      if (op.t === 'create' && 'id' in result && DOCUMENTS.has(op.kind) && !this.docs.has(op.id)) {
        this.docs.set(op.id, { doc: new Y.Doc(), seq: 0, at: this.clock.now })
      }
      return result
    })
    return { results, cursor: this.tree.cursor }
  }
  private feed(device: string, value: unknown) {
    if (!isRecord(value) || typeof value.since !== 'number') throw new Error('feed: no since')
    const since = value.since
    const changed = [...this.tree.entries.values()].filter((entry) => entry.seq > since).sort((a, b) => a.seq - b.seq)
    const page = changed.slice(0, FEED_PAGE)
    const items: FeedItem[] = page.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      ...(this.hiddenFrom(device, entry.id)
        ? { parent: null, name: entry.id, deleted: true }
        : { parent: entry.parent, name: entry.name, deleted: entry.deleted }),
      ...(this.makers.has(entry.id) && !this.hiddenFrom(device, entry.id) ? { own: true as const } : {}),
      seq: entry.seq,
      docSeq: entry.docSeq,
      epoch: 1,
      hash: this.fileHashes.get(entry.id) ?? '',
      size: 0,
      by: this.changedBy.get(entry.id) ?? '',
      at: this.changedAt.get(entry.id) ?? 0,
      ...(entry.pos === undefined ? {} : { pos: entry.pos }),
      ...(entry.meta === undefined ? {} : { meta: entry.meta }),
    }))
    const last = page.at(-1)
    const more = changed.length > page.length
    const cursor = more && last ? last.seq : this.tree.cursor
    return { items, cursor, more, order: true, meta: true, owns: true, device }
  }
  private pull(device: string, value: unknown) {
    const request = pullRequestOf(value)
    if (!request) throw new Error('pull: not a request')
    const docs: PullAnswer[] = request.docs.map(({ id, sv }) => {
      const held = this.docs.get(id)
      if (!held || this.hiddenFrom(device, id)) return { id, refused: 'gone' }
      return { id, update: Y.encodeStateAsUpdateV2(held.doc, sv), seq: held.seq }
    })
    return { docs }
  }
  private readonly wrote: { id: string; seq: number; text: string }[] = []
  heldAt(id: string, seq: number): string {
    return this.wrote.filter((one) => one.id === id && one.seq <= seq).at(-1)?.text ?? ''
  }
  private push(device: string, value: unknown) {
    const request = pushRequestOf(value)
    if (!request) throw new Error('push: not a request')
    const docs: PushAnswer[] = request.docs.map((pushed) => {
      const held = this.docs.get(pushed.id)
      if (!held || this.hiddenFrom(device, pushed.id)) return { id: pushed.id, refused: 'gone' }
      const before = this.answered.get(pushed.push)
      if (before) return before
      if (this.plant === 'raced-pushes') this.race(pushed.id, held)
      if (pushed.seq !== held.seq) {
        return {
          id: pushed.id,
          moved: Y.encodeStateAsUpdateV2(held.doc, pushed.base),
          seq: held.seq,
          sv: Y.encodeStateVector(held.doc),
          at: held.at,
        }
      }
      Y.applyUpdateV2(held.doc, pushed.update)
      held.seq += 1
      held.at = this.clock.now
      contentChanged(this.tree, pushed.id, device)
      this.wrote.push({ id: pushed.id, seq: this.tree.cursor, text: held.doc.getText(TEXT).toJSON() })
      const answer: PushAnswer = {
        id: pushed.id,
        ok: true,
        seq: held.seq,
        sv: Y.encodeStateVector(held.doc),
      }
      this.answered.set(pushed.push, answer)
      return answer
    })
    return { docs }
  }
  private race(id: string, held: Document) {
    const times = this.raced.get(id) ?? 0
    if (times >= RACES) return
    this.raced.set(id, times + 1)
    const other = new Y.Doc()
    Y.applyUpdateV2(other, Y.encodeStateAsUpdateV2(held.doc))
    other.clientID = 7 + times
    const before = Y.encodeStateVector(other)
    other.getText(TEXT).insert(0, '_')
    other.getText(TEXT).delete(0, 1)
    Y.applyUpdateV2(held.doc, Y.encodeStateAsUpdateV2(other, before))
    other.destroy()
    held.seq += 1
    held.at = this.clock.now
    contentChanged(this.tree, id, 'racer')
    this.told(() => true)
  }
  async view(): Promise<AccountView> {
    const entries = [...this.tree.entries.values()]
      .filter((entry) => !entry.deleted)
      .map(({ id, kind, parent, name, pos, meta }) => ({
        id,
        kind,
        parent,
        name,
        ...(pos === undefined ? {} : { pos }),
        ...(meta === undefined ? {} : { meta }),
      }))
    const texts: Record<string, string> = {}
    for (const entry of entries) {
      const held = this.docs.get(entry.id)
      if (held) texts[entry.id] = held.doc.getText(TEXT).toJSON()
    }
    const aliases = Object.fromEntries([...aliasesIn(this.tree)].filter(([id]) => !this.tree.entries.has(id)))
    const gone = [...this.tree.entries.values()].filter((entry) => entry.deleted).map((entry) => entry.id)
    return Promise.resolve({ entries, texts, versions: [...this.versions], aliases, gone })
  }
}
