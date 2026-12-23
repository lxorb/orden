import type { HighlightColour } from '@orden/markdown/highlights'
import { lazyCommands } from './lazy-part'

const { load, command } = lazyCommands(() => import('./line-commands'))
export const loadLineCommands = load
export const deleteLine = command((commands) => commands.deleteLine)
export const joinLines = command((commands) => commands.joinLines)
export const sortLines = command((commands) => commands.sortLines)
export const reverseLines = command((commands) => commands.reverseLines)
export const insertLineAbove = command((commands) => commands.insertLineAbove)
export const upperCase = command((commands) => commands.upperCase)
export const lowerCase = command((commands) => commands.lowerCase)
export const titleCase = command((commands) => commands.titleCase)
export const expandSelection = command((commands) => commands.expandSelection)
export const shrinkSelection = command((commands) => commands.shrinkSelection)
export const duplicateBlock = command((commands) => commands.duplicateBlock)
export const moveBlockUp = command((commands) => commands.moveBlockUp)
export const moveBlockDown = command((commands) => commands.moveBlockDown)
const writable =
  <Target extends { state: { readOnly: boolean } }>(run: (target: Target) => boolean): ((target: Target) => boolean) =>
  (target) =>
    !target.state.readOnly && run(target)
export const indentItems = writable(command((commands) => commands.indentItems))
export const outdentItems = writable(command((commands) => commands.outdentItems))
export const moveLineOver = (delta: -1 | 1) => writable(command((commands) => commands.moveLineOver(delta)))
export const copyLineOver = (delta: -1 | 1) => writable(command((commands) => commands.copyLineOver(delta)))
export const clearFormatting = command((commands) => commands.clearFormatting)
export const marksAcross = (mark: string, adding = false) => command((commands) => commands.marksAcross(mark, adding))
export const highlightAcross = (colour: HighlightColour) => command((commands) => commands.highlightAcross(colour))
