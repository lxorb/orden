import { frame, unframe } from '@orden/sync-core'
import { invoke } from '../../crate/src/api'
import {
  answerOf,
  changeOf,
  countsOf,
  openedOf,
  queryOf,
  StoreError,
  type Answers,
  type Change,
  type Query,
  type SyncStore,
} from './store'

const MOST_BYTES = 4 * 1024 * 1024
async function answered(queries: readonly Query[]): Promise<unknown> {
  const pieces: Uint8Array[] = []
  let piece = bytesOf(await invoke('sync_store_read', { queries, most: MOST_BYTES }))
  for (;;) {
    if (piece.length < 4) return null
    const more = new DataView(piece.buffer, piece.byteOffset).getUint32(0)
    pieces.push(piece.subarray(4))
    if (!more) return unframe(await whole(pieces))
    piece = bytesOf(await invoke('sync_store_read_on', { more }))
  }
}
async function whole(pieces: readonly Uint8Array[]): Promise<Uint8Array> {
  const [first] = pieces
  if (first && pieces.length === 1) return first
  return new Uint8Array(await new Blob(pieces as Uint8Array<ArrayBuffer>[]).arrayBuffer())
}
export async function openNative(account: string, lead = false, device?: string): Promise<SyncStore> {
  const opened = openedOf(await invoke('sync_store_open', { account, lead, device }))
  const claim = crypto.randomUUID()
  let writes = 0
  return {
    opened,
    async read<const Q extends readonly Query[]>(queries: Q): Promise<Answers<Q>> {
      for (const query of queries) queryOf(query)
      const answers = await answered(queries)
      if (!Array.isArray(answers) || answers.length !== queries.length) {
        throw new StoreError('the sync store answered an odd read')
      }
      return queries.map((query, at) => answerOf(query, answers[at])) as Answers<Q>
    },
    async write(changes: readonly Change[], lasts = false): Promise<number[]> {
      for (const change of changes) changeOf(change)
      const sent = frame({ changes, lasts })
      const write = (writes += 1)
      for (let from = 0; ; from += MOST_BYTES) {
        const bytes = sent.subarray(from, from + MOST_BYTES)
        const counts = await invoke('sync_store_write', { claim, write, from, size: sent.length, bytes })
        if (from + bytes.length === sent.length) return countsOf(counts, changes.length)
      }
    },
    cleanExit: (clean) => invoke('sync_store_clean_exit', { clean }),
    close: () => invoke('sync_store_close'),
  }
}
export async function deviceNative(account: string): Promise<string | null> {
  const device = await invoke('sync_store_device', { account })
  return typeof device === 'string' ? device : null
}
export function forgetNative(account: string): Promise<void> {
  return invoke('sync_store_forget', { account })
}
export function bytesOf(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (Array.isArray(raw) && raw.every((one) => Number.isInteger(one) && one >= 0 && one < 256)) {
    return Uint8Array.from(raw as number[])
  }
  throw new StoreError('the sync store answered something that is not bytes')
}
