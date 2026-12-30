import { type Exportable, EXPORT_FORMATS, formatOf, NOTE_FORMATS } from './formats'

export type ExportKind = 'note' | 'canvas' | 'pages' | 'file' | 'none'
export const EXPORT_EXTRAS = [
  { id: 'svg', label: 'Export as SVG' },
  { id: 'copy', label: 'Save a copy' },
] as const
export type ExportId = Exportable | (typeof EXPORT_EXTRAS)[number]['id']
const OFFERS: Record<ExportKind, readonly ExportId[]> = {
  note: NOTE_FORMATS.map((format) => format.id),
  canvas: ['png', 'svg', 'pdf'],
  pages: ['pdf', 'png', 'svg'],
  file: ['copy'],
  none: [],
}
export const offeredBy = (kind: ExportKind): readonly ExportId[] => OFFERS[kind]
export const EXPORT_KEYS: readonly ExportId[] = [...EXPORT_FORMATS, ...EXPORT_EXTRAS].map((one) => one.id)
export interface Open {
  exports: ExportKind
  path: string | null
}
export function exportKindOf(open: Open | null): ExportKind {
  if (!open) return 'none'
  return open.exports === 'file' && open.path === null ? 'none' : open.exports
}
export const isNoteFormat = (id: ExportId): id is Exportable => formatOf(id) !== undefined
export const labelOf = (id: ExportId): string =>
  EXPORT_EXTRAS.find((one) => one.id === id)?.label ?? `Export as ${formatOf(id)?.label ?? id}`
export const canPrint = typeof window !== 'undefined' && typeof window.print === 'function'
const PRINTABLE: ReadonlySet<string> = new Set(['note', 'canvas', 'pages'])
export const printable = (kind: string | undefined): boolean => kind !== undefined && PRINTABLE.has(kind)
