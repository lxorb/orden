import type { EditorView } from '@orden/editor'
import { modes } from '../../modes/src/api'
import type { Group } from './fields'
import { mode } from './held'

export function markdownGroups(view: EditorView | undefined): Group[] {
  return [
    {
      title: 'Markdown',
      fields: [
        {
          kind: 'switch',
          key: 'markdown.showMarkdown',
          label: 'Show markdown while writing',
          hint: 'Shows a mark such as ** or # while the cursor is in it; off keeps every mark out of sight.',
          words: ['syntax', 'marks', 'wysiwyg', 'rich text'],
          initial: true,
          get: () => !modes.quietMarks,
          set: (on) => modes.set('quietMarks', !on, view),
        },
        {
          kind: 'switch',
          key: 'markdown.openInSource',
          label: 'Open notes in source mode',
          words: ['source mode', 'raw', 'plain text', 'default editing mode'],
          ...mode('source'),
        },
        {
          kind: 'switch',
          key: 'markdown.smartPunctuation',
          label: 'Smart punctuation',
          hint: 'Turns straight quotes and dashes into typographic ones as you type.',
          ...mode('punctuation', view),
        },
      ],
    },
    {
      title: 'Numbering',
      fields: [
        {
          kind: 'switch',
          key: 'markdown.numberHeadings',
          label: 'Number headings',
          ...mode('numbers', view),
        },
        {
          kind: 'switch',
          key: 'markdown.numberEquations',
          label: 'Number equations',
          ...mode('equationNumbers', view),
        },
      ],
    },
    {
      title: 'Direction',
      fields: [
        {
          kind: 'switch',
          key: 'markdown.rightToLeft',
          label: 'Right to left',
          ...mode('rtl', view),
        },
      ],
    },
  ]
}
