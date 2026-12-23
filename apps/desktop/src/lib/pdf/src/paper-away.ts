import { mark } from '../../platform/src/api'
import { Asking } from './asking'

export interface AwayDraw {
  number: number
  scale: number
  offsetX: number
  offsetY: number
  width: number
  height: number
}
export type AwayAsked =
  | { kind: 'open'; doc: number; bytes: ArrayBuffer }
  | { kind: 'close'; doc: number }
  | { kind: 'drop'; id: number }
  | ({ kind: 'draw'; id: number; doc: number } & AwayDraw)
export interface AwaySaid {
  id: number
  image: ImageBitmap | null
}
const worker = new Asking<AwaySaid>(() => new Worker(new URL('./paper-worker.ts', import.meta.url), { type: 'module' }))
let docs = 0
const open = new Set<number>()
export function openAway(bytes: Uint8Array): number {
  const doc = ++docs
  const copy = bytes.slice().buffer
  open.add(doc)
  worker.tell({ kind: 'open', doc, bytes: copy } satisfies AwayAsked, [copy])
  return doc
}
export function closeAway(doc: number): void {
  if (!open.delete(doc)) return
  if (open.size) worker.tell({ kind: 'close', doc } satisfies AwayAsked)
  else {
    worker.end()
    mark('paper worker ended')
  }
}
export const drawAway = async (doc: number, draw: AwayDraw, signal: AbortSignal): Promise<ImageBitmap | null> =>
  open.has(doc) && !signal.aborted ? worker.ask({ kind: 'draw', doc, ...draw }, [], signal) : null
