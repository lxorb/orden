import type { outlineKit } from '../../ui-kit/src/api'
import { workspace } from '../../workspace/src/api'

export type OutlineKit = Awaited<ReturnType<typeof outlineKit>>
export const FOOTNOTES_KEY = 'footnotes'
export const outlineNote = (): string => workspace.panelTab?.path ?? workspace.panelTab?.id ?? ''
export function folding(kit: OutlineKit) {
  const note = outlineNote()
  const folded = workspace.places.outline(note)
  const keys = kit.foldable(workspace.headings)
  if (!keys.length) return null
  const all = kit.foldedAll(workspace.headings, folded)
  const keep = [...folded].filter((key) => key === FOOTNOTES_KEY)
  return { all, turn: () => workspace.places.setOutline(note, all ? keep : [...keep, ...keys]) }
}
