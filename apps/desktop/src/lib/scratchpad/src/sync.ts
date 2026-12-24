import { TEXT } from '@orden/rooms'
import { padEdits, textops, type PadAnswer, type PadTrade } from '@orden/sync-core'
import * as Y from 'yjs'
import type { Edit } from '@orden/scan/search/replace'
import { isRecord, isString, type Turn } from '../../platform/src/api'
import { joined } from './words'

export interface PadServer {
  trade(trade: PadTrade): Promise<PadAnswer | null>
}
export interface PadDisk {
  read(key: string): Promise<unknown>
  keep(key: string, value: unknown): Promise<void>
}
export interface PadText {
  onDisk(): Promise<string>
  arrived(over: string, edits: readonly Edit[]): Promise<string | null>
}
type InTurn = <T>(name: string, run: (turn: Turn) => Promise<T>) => Promise<T>
interface Shared {
  doc: Uint8Array
  server: Uint8Array
  stopped?: 'written' | 'unwritten'
}
interface Last {
  owner: string
  text: string
}
const LAST = 'last'
const MOST_ROUNDS = 4
const NOTHING = Y.encodeStateVector(new Y.Doc())
const isBytes = (value: unknown): value is Uint8Array => value instanceof Uint8Array
function sharedLast(kept: unknown, now: string): Shared | null {
  if (!isRecord(kept)) return null
  const { doc, server, wrote, over, before, beforeServer } = kept
  if (!isBytes(doc) || !isBytes(server)) return null
  if (!isString(wrote) || !isBytes(before) || !isBytes(beforeServer)) return { doc, server }
  const written = isString(over) ? typedOver(wrote, now) < typedOver(over, now) : wrote === now
  return written ? { doc, server, stopped: 'written' } : { doc: before, server: beforeServer, stopped: 'unwritten' }
}
const typedOver = (words: string, now: string): number =>
  padEdits(words, now).reduce((sum, { from, to, insert }) => sum + to - from + insert.length, 0)
const lastOf = (value: unknown): Last | null =>
  isRecord(value) && isString(value.owner) && isString(value.text) ? { owner: value.owner, text: value.text } : null
const folded = (words: Y.Text, to: string): boolean => textops(words, words.toJSON(), to) > 0
function covers(server: Uint8Array, mine: Uint8Array): boolean {
  const theirs = Y.decodeStateVector(server)
  for (const [client, clock] of Y.decodeStateVector(mine)) {
    if ((theirs.get(client) ?? 0) < clock) return false
  }
  return true
}
function carried(words: Y.Text, now: string, last: Last | null, owner: string) {
  const mine = last && last.owner !== owner && now === last.text ? '' : now
  const theirs = words.toJSON()
  if (!mine.trim() || mine.trim() === theirs.trim()) return
  folded(words, theirs.trim() ? joined(theirs, mine) : mine)
}
export class PadSync {
  constructor(
    private readonly text: PadText,
    private readonly disk: PadDisk,
    private readonly inTurn: InTurn,
  ) {}
  exchange(owner: string, server: PadServer): Promise<void> {
    return this.inTurn(`orden:pad:${owner}`, async (turn) => {
      for (let round = 0; round < MOST_ROUNDS; round++) if (!(await this.owesMore(owner, server, turn))) return
    })
  }
  left(owner: string): Promise<void> {
    return this.inTurn(`orden:pad:${owner}`, async (turn) => {
      const text = await this.text.onDisk()
      await turn.write(() => this.disk.keep(LAST, { owner, text }))
    })
  }
  private async owesMore(owner: string, server: PadServer, turn: Turn): Promise<boolean> {
    const now = await this.text.onDisk()
    const shared = sharedLast(await this.disk.read(owner), now)
    const last = lastOf(await this.disk.read(LAST))
    const doc = new Y.Doc()
    if (shared) Y.applyUpdateV2(doc, shared.doc)
    const sent = shared?.server ?? NOTHING
    const words = doc.getText(TEXT)
    const joining = !shared || (last ? last.owner !== owner : shared.stopped !== 'written')
    if (!joining && (folded(words, now) || shared.stopped)) {
      await turn.write(() => this.disk.keep(LAST, { owner, text: now }))
      await this.keep(owner, { doc, server: sent }, turn)
    }
    const answer = await server.trade({ sv: Y.encodeStateVector(doc), update: Y.encodeStateAsUpdateV2(doc, sent) })
    if (!answer) return false
    const before = Y.encodeStateAsUpdateV2(doc)
    Y.applyUpdateV2(doc, answer.update)
    if (joining) carried(words, now, last, owner)
    const wrote = words.toJSON()
    await this.keep(owner, { doc, server: answer.sv, wrote, over: now, before, beforeServer: sent }, turn)
    const after = await turn.write(() => this.text.arrived(now, padEdits(now, wrote)))
    if (after === null) return true
    await turn.write(() => this.disk.keep(LAST, { owner, text: wrote }))
    await this.keep(owner, { doc, server: answer.sv }, turn)
    return after !== wrote || !covers(answer.sv, Y.encodeStateVector(doc))
  }
  private keep(
    owner: string,
    held: { doc: Y.Doc; server: Uint8Array } & Partial<Record<'wrote' | 'over', string>> &
      Partial<Record<'before' | 'beforeServer', Uint8Array>>,
    turn: Turn,
  ): Promise<void> {
    return turn.write(() => this.disk.keep(owner, { ...held, doc: Y.encodeStateAsUpdateV2(held.doc) }))
  }
}
