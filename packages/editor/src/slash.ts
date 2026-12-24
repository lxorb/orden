import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { inCode } from './code'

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
export type ListScrollbar = (list: HTMLElement, host: HTMLElement) => () => void
let scrollbar: ListScrollbar | null = null
export function setListScrollbar(next: ListScrollbar | null) {
  scrollbar = next
}
export const listScrollbar = (): ListScrollbar | null => scrollbar
const shapes = new WeakMap<Completion, SlashShape | null>()
export const slashShape = (completion: Completion): SlashShape | null | undefined => shapes.get(completion)
export const isSlash = (completion: Completion): boolean => shapes.has(completion)
export const SLASH_TYPED = /(?:^|\s)\/([\w-]*)$/
const insert = (block: SlashBlock) => (view: EditorView, _completion: Completion, from: number, to: number) => {
  view.dispatch({
    changes: { from: from - 1, to },
    selection: { anchor: from - 1 },
    userEvent: 'input.complete',
  })
  block.run(view)
}
export function slashCompletions(
  context: CompletionContext,
): CompletionResult | Promise<CompletionResult | null> | null {
  const view = context.view
  const line = context.state.doc.lineAt(context.pos)
  const typed = SLASH_TYPED.exec(line.text.slice(0, context.pos - line.from))
  if (!typed || inCode(context.state, context.pos, -1)) return null
  if (!rows)
    return loadRows().then((loaded) => {
      rows = loaded
      return slashCompletions(context)
    })
  const blocks = rows().filter((block) => !view || !block.ready || block.ready(view))
  if (!blocks.length) return null
  const groups = [...new Set(blocks.flatMap((block) => (block.group ? [block.group] : [])))]
  return {
    from: context.pos - (typed[1] ?? '').length,
    options: blocks.map((block, at) => {
      const option: Completion = {
        label: block.label,
        apply: insert(block),
        type: 'text',
        boost: blocks.length - at,
        ...(block.group ? { section: { name: block.group, rank: groups.indexOf(block.group) } } : {}),
        ...(block.markdown ? { detail: block.markdown } : {}),
      }
      shapes.set(option, block.icon ?? null)
      return option
    }),
  }
}
