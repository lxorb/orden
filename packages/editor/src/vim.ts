import type { StateEffect } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { lazyPart } from './lazy-part'
import { flushTableEdits } from './table/widget'

export type VimMode = 'normal' | 'insert' | 'visual' | 'replace'
export interface VimCommands {
  write(): void
  quit(): void
  edit(): void
}
let commands: VimCommands | null = null
export function setVimCommands(next: VimCommands) {
  commands = next
}
export const vimCommands = (): VimCommands | null => commands
export type VimReport = (view: EditorView, mode: VimMode | null) => void
let report: VimReport | null = null
export function onVimMode(next: VimReport) {
  report = next
}
export const vimReport = (): VimReport | null => report
export function modeOf(mode: string | undefined): VimMode {
  const first = (mode ?? '').split(' ')[0]
  if (first === 'insert' || first === 'visual' || first === 'replace') return first
  return 'normal'
}
let wanted = false
const modal = lazyPart(
  () => import('./vim-mode'),
  (module) => (wanted ? module.modalEditing : []),
)
export const loadVim = modal.load
export const vimExtensions = () => modal.extension([])
export function vimEffect(on: boolean): StateEffect<unknown> {
  wanted = on
  if (on && !modal.loaded()) void loadVim()
  return modal.again()
}
export function setVim(view: EditorView, on: boolean) {
  flushTableEdits()
  view.dispatch({ effects: vimEffect(on) })
}
