import type { StateCommand } from '@codemirror/state'
import { type HighlightColour, highlightTone } from '@orden/markdown/highlights'
import { toggleHighlight } from './marking'

let sticky: HighlightColour = highlightTone(null)
export function setHighlightColour(colour: HighlightColour) {
  sticky = colour
}
export const highlightSelection: StateCommand = (target) => toggleHighlight(sticky)(target)
