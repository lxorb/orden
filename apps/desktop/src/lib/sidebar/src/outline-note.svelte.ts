import { workspace } from '../../workspace/src/api'

export const FOOTNOTES_KEY = 'footnotes'
export const outlineNote = (): string => workspace.panelNote ?? workspace.panelTab?.id ?? ''
export const foldTool = $state({ shown: false, folded: false, run: (): void => undefined })
