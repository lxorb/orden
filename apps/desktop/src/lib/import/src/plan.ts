import type { Times } from './sources'

const IMPORTED = 'Imported'
interface Format {
  name: string
  folder?: string
  brand?: string
}
const formats = <Id extends string>(all: Record<Id, Format>): Readonly<Record<Id, Format>> => all
export const FORMATS = formats({
  notion: { name: 'Notion', brand: 'notion' },
  evernote: { name: 'Evernote', brand: 'evernote' },
  keep: { name: 'Google Keep', brand: 'googlekeep' },
  bear: { name: 'Bear', brand: 'bear' },
  logseq: { name: 'Logseq', brand: 'logseq' },
  roam: { name: 'Roam', brand: 'roamresearch' },
  craft: { name: 'Craft', brand: 'craft' },
  obsidian: { name: 'Obsidian', brand: 'obsidian' },
  onenote: { name: 'OneNote', brand: 'microsoftonenote' },
  tomboy: { name: 'Tomboy' },
  'apple-notes': { name: 'Apple Notes', brand: 'apple' },
  journal: { name: 'Apple Journal', folder: 'Journal', brand: 'apple' },
  table: { name: 'A table', folder: IMPORTED },
  markdown: { name: 'Markdown files', folder: IMPORTED },
  pandoc: { name: 'A document', folder: IMPORTED },
  'pdf-pages': { name: 'A PDF, as pages to write on', folder: 'Papers' },
  todoist: { name: 'Todoist', folder: '', brand: 'todoist' },
})
export type FormatId = keyof typeof FORMATS
export const folderOfFormat = (format: FormatId): string => FORMATS[format].folder ?? FORMATS[format].name
export const isUnnamed = (format: FormatId): boolean => FORMATS[format].folder === IMPORTED

export type Planned = (
  | { kind: 'note'; path: string; text: string }
  | { kind: 'file'; path: string; bytes: () => Promise<Uint8Array>; pages?: true }
) & { times?: Times }
export interface Trouble {
  path: string
  why: string
}
export interface ImportPlan {
  format: FormatId
  files: Planned[]
  lost: string[]
  failed?: Trouble[]
  skipped?: string[]
}
export interface Counts {
  notes: number
  files: number
}
export function counts({ files }: ImportPlan): Counts {
  const notes = files.filter((one) => one.kind === 'note').length
  return { notes, files: files.length - notes }
}
