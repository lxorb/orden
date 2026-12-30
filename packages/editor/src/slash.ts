import type { EditorView } from '@codemirror/view'

type ShapeAttrs = Readonly<Record<string, string | number | undefined>>
export type SlashShape = readonly (readonly [tag: string, attrs: ShapeAttrs])[]
export interface SlashBlock {
  label: string
  run: (view: EditorView) => void
  group?: string
  icon?: SlashShape
  markdown?: string
  ready?: (view: EditorView) => boolean
}
let rows: (() => SlashBlock[]) | null = null
let loadRows = (): Promise<() => SlashBlock[]> => Promise.resolve(() => [])
export function setBlocks(next: typeof loadRows) {
  rows = null
  loadRows = next
}
export const slashRows = (): (() => SlashBlock[]) | null => rows
export const slashRowsLoaded = async (): Promise<void> => {
  rows = await loadRows()
}
export type ListScrollbar = (list: HTMLElement, host: HTMLElement) => () => void
let scrollbar: ListScrollbar | null = null
export function setListScrollbar(next: ListScrollbar | null) {
  scrollbar = next
}
export const listScrollbar = (): ListScrollbar | null => scrollbar
