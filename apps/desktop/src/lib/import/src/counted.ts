import { attachmentsMissing } from '../../ui-kit/src/api'

export const counted = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`
export const lostLine = (count: number, one: string, many: string, rest = ''): string[] =>
  count ? [`${counted(count, one, many)}${rest}`] : []
export const missingLine = (count: number): string[] => (count ? [attachmentsMissing(count)] : [])
export const unreadLine = (count: number): string[] =>
  lostLine(count, 'file could not be read, so it was left out', 'files could not be read, so they were left out')
export const binnedLine = (count: number): string[] =>
  lostLine(count, 'note was in the bin and stays', 'notes were in the bin and stay', ' there')
export const archivedLine = (count: number): string[] =>
  lostLine(count, 'archived note is', 'archived notes are', ' in a folder called Archive')
export const flattenedLine = (count: number): string[] =>
  lostLine(
    count,
    'block reference was written out as the words it',
    'block references were written out as the words they',
    ' pointed at',
  )
export const htmlLine = (count: number): string[] =>
  lostLine(
    count,
    'page came as HTML, so its words are kept and its look is not',
    'pages came as HTML, so their words are kept and their look is not',
  )
