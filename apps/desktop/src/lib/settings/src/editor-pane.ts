import type { EditorView } from '@orden/editor'
import { DEFAULTS, modes } from '../../modes/src/api'
import { formerNames } from '../../new-here/src/api'
import { middleButton, penButton, penWidth } from '../../pen-button/src/api'
import { isMobile, platform } from '../../platform/src/api'
import type { Pane } from './fields'
import { labelled, mode } from './held'

export function editorPane(view: EditorView | undefined): Pane {
  return {
    id: 'editor',
    label: 'Editor',
    groups: [
      {
        title: 'Text',
        fields: [
          {
            kind: 'slider',
            key: 'editor.textSize',
            label: 'Text size',
            words: ['font', 'zoom', 'bigger', 'smaller'],
            min: 0.8,
            max: 1.6,
            step: 0.05,
            unit: '×',
            initial: DEFAULTS.zoom,
            get: () => modes.zoom,
            set: (value) => modes.setZoom(value),
          },
          {
            kind: 'slider',
            key: 'editor.lineSpacing',
            label: 'Line spacing',
            words: ['line height', 'leading'],
            min: 1.3,
            max: 2.2,
            step: 0.02,
            ...mode('lineHeight', view),
          },
          {
            kind: 'slider',
            key: 'editor.lineWidth',
            label: 'Line width',
            words: ['column', 'wide', 'readable width'],
            min: 30,
            max: 70,
            step: 1,
            unit: 'rem',
            ...mode('width', view),
          },
          {
            kind: 'switch',
            key: 'editor.headingColours',
            label: 'Colour headings by level',
            hint: 'Gives each heading level its own colour in notes and the reading view; off, headings take the text colour.',
            words: ['heading', 'colour', 'color', 'level', 'title'],
            ...mode('headingColours'),
          },
          {
            kind: 'switch',
            key: 'editor.codeLineNumbers',
            label: 'Line numbers in code blocks',
            words: ['gutter', 'code'],
            ...mode('lineNumbers', view),
          },
        ],
      },
      {
        title: 'Writing',
        fields: [
          {
            kind: 'switch',
            key: 'editor.closeBrackets',
            label: 'Close brackets and quotes',
            words: ['auto pair', 'autoclose'],
            ...mode('closeBrackets', view),
          },
        ],
      },
      {
        title: 'Canvases and notebooks',
        fields: [
          {
            kind: 'select',
            key: 'editor.newPages',
            label: 'New pages',
            words: formerNames('pages'),
            options: labelled({ a4: 'A4', letter: 'Letter', long: 'Long page' }),
            ...mode('pagesPaper'),
          },
          {
            kind: 'select',
            key: 'editor.penWidth',
            label: 'Pen width',
            words: ['zoom', 'thickness', 'stroke', 'line', 'draw'],
            options: labelled({ page: 'Same on the page', screen: 'Same on screen' }),
            initial: 'page',
            get: () => penWidth.does,
            set: (value) => penWidth.set(value),
          },
          {
            kind: 'select',
            key: 'editor.penButton',
            label: 'Pen button',
            words: ['stylus', 'surface', 's pen', 'barrel', 'side button', 'draw'],
            shown: () => platform() !== 'ios',
            options: labelled({ erase: 'Eraser', lasso: 'Lasso', hand: 'Pan', none: 'None' }),
            initial: 'erase',
            get: () => penButton.does,
            set: (value) => penButton.set(value),
          },
          {
            kind: 'select',
            key: 'editor.middleButton',
            label: 'Middle mouse button',
            words: ['wheel', 'click', 'draw', 'select'],
            shown: () => !isMobile,
            options: labelled({ hand: 'Pan', lasso: 'Lasso' }),
            initial: 'hand',
            get: () => middleButton.does,
            set: (value) => middleButton.set(value),
          },
        ],
      },
    ],
  }
}
