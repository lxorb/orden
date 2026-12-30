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
  turned(over: string): Promise<boolean>
}
type InTurn = <T>(name: string, run: (turn: Turn) => Promise<T>) => Promise<T>
interface Shared {
  doc: Uint8Array
  server: Uint8Array
  over?: string
}
interface Last {
  owner: string
  joining?: boolean
  leaving?: string
}
const ONE_PAD = 'orden:pad'
const LAST = 'whose'
const LAST_BEFORE = 'last'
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
function lastOf(value: unknown): Last | null {
  if (!isRecord(value) || !isString(value.owner)) return null
  const { owner, joining, leaving } = value
  return { owner, ...(joining === true ? { joining } : {}), ...(isString(leaving) ? { leaving } : {}) }
}
const joins = (last: Last | null, shared: Shared | null): boolean => !shared || !!last?.joining
const folded = (words: Y.Text, to: string): boolean => textops(words, words.toJSON(), to) > 0
function caughtUp(words: Y.Text, shared: Shared | null, now: string): boolean {
  const over = shared?.over ?? words.toJSON()
  return folded(words, mergedOn(over, now, words.toJSON())) || over !== now
}
function covers(server: Uint8Array, mine: Uint8Array): boolean {
  const theirs = Y.decodeStateVector(server)
  for (const [client, clock] of Y.decodeStateVector(mine)) {
    if ((theirs.get(client) ?? 0) < clock) return false
  }
  return true
}
function carried(words: Y.Text, now: string) {
  const theirs = words.toJSON()
  if (!now.trim() || now.trim() === theirs.trim()) return
  folded(words, theirs.trim() ? joined(theirs, now) : now)
}
export class PadSync {
  constructor(
    private readonly text: PadText,
    private readonly disk: PadDisk,
    private readonly inTurn: InTurn,
    private readonly gone: (owner: string) => boolean,
    private readonly rest: () => Promise<void>,
  ) {}
  exchange(owner: string, server: PadServer): Promise<void> {
    return this.inTurn(ONE_PAD, async (turn) => {
      await this.handedTo(owner, turn)
      for (let round = 0; round < MOST_ROUNDS; round++) {
        const both = await this.traded(owner, server, turn).finally(this.rest)
        if (both !== null) return
      }
    })
  }
  joins(owner: string, server: PadServer): Promise<void> {
    return this.inTurn(ONE_PAD, async (turn) => {
      if (!(await this.owes(owner))) {
        await this.text.turned(await this.text.onDisk())
        return
      }
      await this.handedTo(owner, turn)
      for (let round = 0; round < MOST_ROUNDS; round++) {
        const both = await this.traded(owner, server, turn).finally(this.rest)
        if (both !== null && (await this.text.turned(both))) return this.handedTo(null, turn)
      }
    })
  }
  private async owes(owner: string): Promise<boolean> {
    if (await this.last()) return true
    const now = await this.text.onDisk()
    if (now.trim()) return true
    const shared = sharedLast(await this.disk.read(owner), now)
    return !!shared && !covers(shared.server, Y.encodeStateVectorFromUpdateV2(shared.doc))
  }
  belongsTo(owner: () => string | null): Promise<void> {
    return this.inTurn(ONE_PAD, (turn) => this.handedTo(owner(), turn))
  }
  private async last(): Promise<Last | null> {
    const row = await this.disk.read(LAST)
    return lastOf(row === undefined ? await this.disk.read(LAST_BEFORE) : row)
  }
  private async handedTo(owner: string | null, turn: Turn): Promise<void> {
    const last = await this.last()
    if (last ? last.owner === owner && last.leaving === undefined : owner === null) return
    if (last && !this.gone(last.owner)) await this.putAway(last, turn)
    await turn.write(() => this.disk.keep({ [LAST]: owner === null ? null : { owner, joining: true } }))
  }
  private async putAway(last: Last, turn: Turn): Promise<void> {
    const { owner } = last
    let went = last.leaving
    let met = false
    for (let round = 0; round < MOST_ROUNDS; round++) {
      if (went === undefined) {
        const now = await this.text.onDisk()
        const shared = sharedLast(await this.disk.read(owner), now)
        const doc = new Y.Doc()
        if (shared) Y.applyUpdateV2(doc, shared.doc)
        if (!met && joins(last, shared)) carried(doc.getText(TEXT), now)
        else caughtUp(doc.getText(TEXT), shared, now)
        const kept = { doc: Y.encodeStateAsUpdateV2(doc), server: shared?.server ?? NOTHING, over: now }
        await turn.write(() => this.disk.keep({ [owner]: kept, [LAST]: { owner, joining: true, leaving: now } }))
        went = now
        met = true
      }
      const over = went
      if ((await turn.write(() => this.text.arrived(over, padEdits(over, '')))) !== null) return
      went = undefined
    }
    throw new Error('the scratchpad of the last account is still being written')
  }
  private async traded(owner: string, server: PadServer, turn: Turn): Promise<string | null> {
    const now = await this.text.onDisk()
    const shared = sharedLast(await this.disk.read(owner), now)
    const last = await this.last()
    const doc = new Y.Doc()
    if (shared) Y.applyUpdateV2(doc, shared.doc)
    const sent = shared?.server ?? NOTHING
    const words = doc.getText(TEXT)
    const keep = (sv: Uint8Array, over: string) =>
      turn.write(() =>
        this.disk.keep({
          [owner]: { doc: Y.encodeStateAsUpdateV2(doc), server: sv, over },
          [LAST]: { owner },
        }),
      )
    const joining = joins(last, shared)
    if (!joining && caughtUp(words, shared, now)) await keep(sent, now)
    const answer = await server.trade({ sv: Y.encodeStateVector(doc), update: Y.encodeStateAsUpdateV2(doc, sent) })
    if (!answer) return now
    Y.applyUpdateV2(doc, answer.update)
    if (joining) carried(words, now)
    const wrote = words.toJSON()
    await keep(answer.sv, now)
    const after = await turn.write(() => this.text.arrived(now, padEdits(now, wrote)))
    if (after === null) return null
    await keep(answer.sv, wrote)
    return after === wrote && covers(answer.sv, Y.encodeStateVector(doc)) ? wrote : null
  }
}
