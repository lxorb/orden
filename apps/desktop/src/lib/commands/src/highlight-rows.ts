import { type EditorView, runHere, toggleHighlight } from '@orden/editor'
import { HIGHLIGHT_COLOURS } from '@orden/markdown/highlights'
import { modes } from '../../modes/src/api'
import type { MenuItem } from '../../ui-kit/src/api'

export const highlightRows = (view?: EditorView): MenuItem[] =>
  HIGHLIGHT_COLOURS.map((colour) => ({
    label: colour.name,
    dot: `var(--canvas-${colour.tone ?? 3})`,
    checked: colour.tone === modes.highlightTone,
    run: () => {
      modes.set('highlightTone', colour.tone)
      if (view) runHere(view, toggleHighlight(colour))
    },
  }))
