import type { OpenNote } from '@orden/contracts'
import type { FileDrawing, NoteIndex } from '@orden/editor'
import type { Canvas } from '@orden/markdown/canvas'
import type { Answer, Query } from '@orden/scan/search/query'

type BaseAsk = Parameters<NonNullable<NoteIndex['mountBase']>>[1]
type FileDrawer = (card: HTMLElement, file: FileDrawing & { root: string }) => () => void
type BaseMounter = (host: HTMLElement, ask: BaseAsk, from: string | null, stranger: boolean) => () => void
interface DrawnPlane {
  relinked(change: (canvas: Canvas) => Canvas): boolean
}
type SpaceSearch = (root: string, query: Query, most: number, excluded: readonly string[]) => Promise<Answer>
interface LinkServices {
  readonly html: (text: string, path: string | null) => Promise<string>
  readonly files: () => Promise<FileDrawer>
  readonly bases: () => Promise<BaseMounter>
  readonly plane: (note: OpenNote) => Promise<DrawnPlane | null>
  readonly search: SpaceSearch
}
const nothing = () => () => undefined
let served: LinkServices = {
  html: () => Promise.resolve(''),
  files: () => Promise.resolve(nothing),
  bases: () => Promise.resolve(nothing),
  plane: () => Promise.resolve(null),
  search: () => Promise.resolve({ ended: 'unread', some: [] }),
}
export function serveLinks(part: Partial<LinkServices>): void {
  served = { ...served, ...part }
}
export const services = (): LinkServices => served
let loaded: typeof import('./query-block') | null = null
export async function queryRowsHtml(code: string, nothing: string, root: string | null = null): Promise<string | null> {
  loaded ??= await import('./query-block')
  return loaded.queryRowsHtml(code, nothing, root)
}
export const pressQueryRow = (target: EventTarget | null): boolean => loaded?.pressRow(target) ?? false
