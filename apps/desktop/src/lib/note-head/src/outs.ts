import { type ExportId, offeredBy } from '../../export-formats/src/api'

const FIRST: readonly ExportId[] = ['pdf', 'md', 'html', 'docx', 'png']
export function outsFor(kind: string): { first: readonly ExportId[]; rest: readonly ExportId[] } {
  if (kind === 'note') return { first: FIRST, rest: offeredBy('note').filter((id) => !FIRST.includes(id)) }
  return { first: kind === 'canvas' || kind === 'pages' ? offeredBy(kind) : [], rest: [] }
}
