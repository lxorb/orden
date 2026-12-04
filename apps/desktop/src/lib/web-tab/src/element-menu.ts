export interface Asked {
  x: number
  y: number
  linkURL: string
  srcURL: string
  mediaType: string
  hasImageContents: boolean
  isEditable: boolean
  selectionText: string
  misspelledWord: string
  dictionarySuggestions: string[]
  editFlags: Partial<
    Record<'canUndo' | 'canRedo' | 'canCut' | 'canCopy' | 'canPaste' | 'canDelete' | 'canSelectAll', boolean>
  >
}
export interface Item {
  command: number
  label: string
  kind: 'command' | 'separator'
  enabled: boolean
  checked: boolean
  does?: 'open-link' | 'open-image'
  name?: string
}
export type Act =
  | { act: 'step'; to: 'back' | 'forward' | 'reload' }
  | { act: 'edit'; to: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'delete' | 'selectAll' }
  | { act: 'write'; text: string }
  | { act: 'spell'; word: string }
  | { act: 'copyImage' | 'inspect' | 'print' }
  | { act: 'save'; url: string }
const SEPARATOR: Item = { command: 0, label: '', kind: 'separator', enabled: true, checked: false }
export interface Built {
  items: Item[]
  acts: Map<number, Act>
}
export function built(asked: Asked, back: boolean, forward: boolean): Built {
  const items: Item[] = []
  const acts = new Map<number, Act>()
  const groups: Item[][] = []
  let group: Item[] = []
  let next = 1000
  const row = (label: string, name: string, act: Act | null, enabled = true, does?: Item['does']): void => {
    const command = next++
    group.push({ command, label, kind: 'command', enabled, checked: false, name, ...(does ? { does } : {}) })
    if (act) acts.set(command, act)
  }
  const close = (): void => {
    if (group.length) groups.push(group)
    group = []
  }
  const flags = asked.editFlags
  if (asked.misspelledWord) {
    for (const word of asked.dictionarySuggestions.slice(0, 5)) row(word, 'spell', { act: 'spell', word })
    close()
  }
  if (asked.linkURL) {
    row('Open link in new tab', 'open-link', null, true, 'open-link')
    row('Copy link address', 'copy-link', { act: 'write', text: asked.linkURL })
    row('Save link as…', 'save-link', { act: 'save', url: asked.linkURL })
    close()
  }
  if (asked.mediaType === 'image' && asked.srcURL) {
    row('Open image in new tab', 'open-image', null, true, 'open-image')
    row('Copy image', 'copy-image', { act: 'copyImage' })
    row('Copy image address', 'copy-image-link', { act: 'write', text: asked.srcURL })
    row('Save image as…', 'save-image', { act: 'save', url: asked.srcURL })
    close()
  }
  if (asked.isEditable) {
    row('Undo', 'undo', { act: 'edit', to: 'undo' }, flags.canUndo !== false)
    row('Redo', 'redo', { act: 'edit', to: 'redo' }, flags.canRedo !== false)
    close()
    row('Cut', 'cut', { act: 'edit', to: 'cut' }, flags.canCut !== false)
    row('Copy', 'copy', { act: 'edit', to: 'copy' }, flags.canCopy !== false)
    row('Paste', 'paste', { act: 'edit', to: 'paste' }, flags.canPaste !== false)
    row('Delete', 'delete', { act: 'edit', to: 'delete' }, flags.canDelete !== false)
    close()
    row('Select all', 'select-all', { act: 'edit', to: 'selectAll' }, flags.canSelectAll !== false)
    close()
  } else if (asked.selectionText) {
    row('Copy', 'copy', { act: 'edit', to: 'copy' })
    close()
  } else if (!asked.linkURL && asked.mediaType !== 'image') {
    row('Back', 'back', { act: 'step', to: 'back' }, back)
    row('Forward', 'forward', { act: 'step', to: 'forward' }, forward)
    row('Reload', 'reload', { act: 'step', to: 'reload' })
    close()
    row('Print…', 'print', { act: 'print' })
    close()
  }
  row('Inspect', 'inspect', { act: 'inspect' })
  close()
  groups.forEach((one, at) => {
    if (at) items.push(SEPARATOR)
    items.push(...one)
  })
  return { items, acts }
}
