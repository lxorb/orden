import { type ExportId, offeredBy } from '../../export-formats/src/api'

const FIRST: readonly ExportId[] = ['pdf', 'md', 'html', 'docx', 'png']
type Kind = 'note' | 'canvas' | 'pages' | 'none'
export const exportKindFor = (kind: string): Kind =>
  kind === 'note' || kind === 'canvas' || kind === 'pages' ? kind : 'none'
export function outsFor(kind: string): { first: ExportId[]; rest: ExportId[] } {
  const shape = exportKindFor(kind)
  const offered: ExportId[] = offeredBy(shape).filter((id) => id !== 'copy')
  const first = shape === 'note' ? FIRST.filter((id) => offered.includes(id)) : [...offered]
  return { first, rest: offered.filter((id) => !first.includes(id)) }
}
