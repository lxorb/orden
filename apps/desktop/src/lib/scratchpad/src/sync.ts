import { TEXT } from '@orden/rooms'
import { mergedOn, padEdits, textops, type PadAnswer, type PadTrade } from '@orden/sync-core'
import * as Y from 'yjs'
import type { Edit } from '@orden/scan/search/replace'
import { isRecord, isString, type Turn } from '../../platform/src/api'
import { joined } from './words'

export interface PadServer {
  trade(trade: PadTrade): Promise<PadAnswer | null>
}
export interface PadDisk {
  read(key: string): Promise<unknown>
  keep(changes: Readonly<Record<string, unknown>>): Promise<void>
}
export interface PadText {
  onDisk(): Promise<string>
  arrived(over: string, edits: readonly Edit[]): Promise<string | null>
}
type InTurn = <T>(name: string, run: (turn: Turn) => Promise<T>) => Promise<T>
interface Shared {
  doc: Uint8Array
  server: Uint8Array
  over?: string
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
  const { doc, server, over, wrote, before, beforeServer } = kept
  if (!isBytes(doc) || !isBytes(server)) return null
  if (isString(over)) return { doc, server, over }
  return isBytes(before) && isBytes(beforeServer) && wrote !== now
    ? { doc: before, server: beforeServer }
    : { doc, server }
}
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
      await turn.write(() => this.disk.keep({ [LAST]: { owner, text } }))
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
    const keep = (sv: Uint8Array, over: string) =>
      turn.write(() =>
        this.disk.keep({
          [owner]: { doc: Y.encodeStateAsUpdateV2(doc), server: sv, over },
          [LAST]: { owner, text: over },
        }),
      )
    const joining = !shared || last?.owner !== owner
    if (!joining) {
      const over = shared.over ?? words.toJSON()
      if (folded(words, mergedOn(over, now, words.toJSON())) || over !== now) await keep(sent, now)
    }
    const answer = await server.trade({ sv: Y.encodeStateVector(doc), update: Y.encodeStateAsUpdateV2(doc, sent) })
    if (!answer) return false
    Y.applyUpdateV2(doc, answer.update)
    if (joining) carried(words, now, last, owner)
    const wrote = words.toJSON()
    await keep(answer.sv, now)
    const after = await turn.write(() => this.text.arrived(now, padEdits(now, wrote)))
    if (after === null) return true
    await keep(answer.sv, wrote)
    return after !== wrote || !covers(answer.sv, Y.encodeStateVector(doc))
  }
}
