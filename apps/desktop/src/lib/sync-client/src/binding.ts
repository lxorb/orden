import type { SharedDoc } from '@orden/editor'
import { TEXT } from '@orden/rooms'
import { fold } from '@orden/rooms/fold'
import type * as Y from 'yjs'
import { type Canvas, emptyCanvas, type InkStroke, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { changeBetween } from '@orden/markdown/canvas-diff'
import { type PlaneSurface, type Point } from '@orden/markdown/plane'
import { bind, PlaneBinding } from '../../collab-rooms/src/api'
import { MINE, type Doc } from './docs'
import type { Engine } from './engine'
import type { Landing } from './ingest'
import { judge, turn } from './kinds'

interface Meeting {
  readonly live: Pick<SharedDoc, 'arrived'>
  readonly text: string
}
export interface Held extends Meeting {
  readonly live: SharedDoc
  onDisk: string | null
}
function arrive(note: Meeting, from: string, to: string) {
  const change = fold(from, to)
  if (change) note.live.arrived([change])
}
const NOTHING = () => Promise.resolve()
export interface Base {
  base: string
  asked: string | null
}
export const askedLast = new WeakMap<object, { disk: string | null; words: string }>()
export const givenLast = new WeakMap<object, { to: object; id: string; words: string }>()
function givenTo(note: object, to?: object, id?: string): string | null {
  const given = givenLast.get(note)
  return given && given.to === to && given.id === id ? given.words : null
}
export function baseOf(note: { readonly onDisk: string | null }, to?: object, id?: string): Base {
  const asked = askedLast.get(note)
  return {
    base: givenTo(note, to, id) ?? note.onDisk ?? '',
    asked: asked?.disk === (note.onDisk ?? null) ? asked.words : null,
  }
}
export function planeBase(
  note: { readonly onDisk: string | null },
  surface: PlaneSurface,
  to: object,
  id: string,
  disk: string | null,
  said: Landing,
): Canvas {
  const inBoth = givenTo(note, to, id) ?? (said === 'go' || said === 'again' ? disk : null)
  if (inBoth !== null) return readCanvas(inBoth)
  surface.follow()
  const read = readCanvas(note.onDisk ?? '')
  return said === 'unread' && changeBetween(read, surface.canvas).after === read ? read : emptyCanvas()
}
function agree(engine: Engine, id: string, note: Meeting, doc: Doc, { base, asked }: Base): () => Promise<void> {
  const { shape } = doc
  const mine = note.text
  const theirs = doc.text()
  if (mine === theirs) return NOTHING
  const answer = engine.core.answers.get(id)
  if (answer?.asked === asked) {
    const kept = engine.typedSince(doc, answer, asked, mine)
    arrive(note, mine, doc.text())
    return () => kept
  }
  if (theirs === base) {
    doc.write((live) => turn(shape, live, theirs, mine, MINE))
    return NOTHING
  }
  if (mine === base) {
    arrive(note, mine, theirs)
    return NOTHING
  }
  const judged = judge(shape, base, mine, theirs, { local: Date.now(), remote: doc.pendingAt })
  if (judged.resolution === null) {
    const asking = engine.holdFile(doc, base, mine)
    if (!engine.core.isHeld(id)) arrive(note, mine, doc.text())
    return () => asking
  }
  const resolution = judged.resolution
  doc.write((live) => turn(shape, live, theirs, resolution, MINE))
  arrive(note, mine, resolution)
  return () => engine.keepLost(id, judged.lost, mine, theirs)
}
export type Attached = (() => void) & { bound: () => boolean; waits: () => boolean }
const ELSEWHERE = { arrived: () => undefined }
function askedAbout(engine: Engine, id: string, mine: string): boolean {
  const against = engine.core.held.get(id)?.against
  return against?.t === 'file' && against.local === mine
}
export interface Words {
  readonly mine: string
  readonly base: Base
}
const joinedTo = new WeakMap<object, Doc>()
export interface Hand {
  words(doc: Doc): Words | null
  taken?(mine: string): void
}
export const handOf = (note: Omit<Held, 'live'>, engine: Engine, id: string): Hand => ({
  words: (doc) => (joinedTo.get(note) === doc ? null : { mine: note.text, base: baseOf(note, engine, id) }),
  taken: (words) => void givenLast.set(note, { to: engine, id, words }),
})
export function meetWords(engine: Engine, id: string, doc: Doc, hand: Hand): Promise<'joined' | 'asked' | 'waits'> {
  return engine.core.use(async () => {
    await engine.foldWritten(id)
    const words = hand.words(doc)
    if (!words) return 'joined'
    const { mine, base } = words
    const kept = engine.core.isHeld(id) ? NOTHING : agree(engine, id, { live: ELSEWHERE, text: mine }, doc, base)
    if (!engine.core.isHeld(id)) hand.taken?.(mine)
    await kept()
    if (!engine.core.isHeld(id) || mine === doc.text()) return 'joined'
    return askedAbout(engine, id, mine) ? 'asked' : 'waits'
  }, engine.core.spaceOf(id))
}
export type Handed = 'taken' | 'waits' | 'none'
export function handed(engine: Engine, id: string, hand: Hand): Promise<Handed> {
  return engine.core.use(async () => {
    const doc = engine.joins(id) ? await engine.core.doc(id) : null
    if (!doc) return 'none'
    if ((await meetWords(engine, id, doc, hand)) === 'waits') return 'waits'
    await engine.written(doc)
    return 'taken'
  }, engine.core.spaceOf(id))
}
export async function attach(
  engine: Engine,
  id: string,
  note: Held,
  holds: () => boolean,
  again?: () => void,
  joined?: () => void,
): Promise<Attached | null> {
  const doc = await engine.hold(id)
  if (!doc?.live || !holds()) return null
  let text: Y.Text = doc.live.getText(TEXT)
  let unbind: (() => void) | null = null
  let parted = false
  const gone = () => parted || !holds()
  const join = () => {
    unbind = bind(note.live, text)
    joinedTo.set(note, doc)
    askedLast.delete(note)
    givenLast.delete(note)
  }
  const together = async (): Promise<void> => {
    await engine.foldWritten(id)
    if (gone() || unbind || !engine.joins(id)) return
    const [base, disk] = [baseOf(note, engine, id), note.onDisk]
    const mine = note.text
    const kept = engine.core.isHeld(id) ? NOTHING : agree(engine, id, note, doc, base)
    if (!engine.core.isHeld(id) || mine === doc.text()) join()
    else if (askedAbout(engine, id, mine)) askedLast.set(note, { disk, words: mine })
    await kept()
  }
  const hearing = [
    engine.on('file', (event) => {
      if (event.id === id && unbind && !gone()) note.onDisk = event.text
    }),
    engine.on('free', (event) => {
      if (event.id === id && !unbind) void together().then(() => unbind && joined?.())
    }),
  ]
  doc.replaced = (fresh) => {
    text = fresh.getText(TEXT)
    if (!unbind) return
    unbind()
    const was = note.text
    arrive(note, was, text.toJSON())
    join()
    again?.()
  }
  const part = () => {
    if (unbind && !gone()) givenLast.set(note, { to: engine, id, words: note.text })
    parted = true
    for (const stop of hearing) stop()
    unbind?.()
    if (joinedTo.get(note) === doc) joinedTo.delete(note)
    doc.replaced = null
    void engine.letGo(id)
  }
  await together().catch((error: unknown) => {
    part()
    throw error
  })
  return Object.assign(part, { bound: () => !!unbind && !gone(), waits: () => !unbind && !gone() })
}
export interface PlaneJoin {
  part: () => void
  hand: ((at: Point | null, drawing: InkStroke | null) => void) | null
}
export async function attachPlane(
  engine: Engine,
  id: string,
  note: { readonly onDisk: string | null },
  surface: PlaneSurface,
  holds: () => boolean,
  again?: () => void,
): Promise<PlaneJoin | null> {
  const disk = note.onDisk
  const said = await engine.landing(id, disk, null)
  const doc = await engine.hold(id)
  if (!doc?.live || !holds()) return null
  const join: PlaneJoin = { part: () => undefined, hand: null }
  const joined = (live: Y.Doc, was: Canvas | null) =>
    new PlaneBinding(live, surface, (at, drawing) => join.hand?.(at, drawing), was, MINE)
  let binding = joined(doc.live, planeBase(note, surface, engine, id, disk, said))
  doc.replaced = (fresh) => {
    binding.part()
    binding = joined(fresh, null)
    again?.()
  }
  join.part = () => {
    givenLast.set(note, { to: engine, id, words: writeCanvas(surface.canvas) })
    binding.part()
    doc.replaced = null
    void engine.letGo(id)
  }
  return join
}
