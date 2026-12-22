import type { EditorView } from '@orden/editor'
import { DEFAULTS, modes } from '../../modes/src/api'
import type { Group } from './fields'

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
          initial: DEFAULTS.source,
          get: () => modes.source,
          set: (on) => modes.set('source', on),
        },
        {
          kind: 'switch',
          key: 'markdown.smartPunctuation',
          label: 'Smart punctuation',
          hint: 'Turns straight quotes and dashes into typographic ones as you type.',
          initial: DEFAULTS.punctuation,
          get: () => modes.punctuation,
          set: (on) => modes.set('punctuation', on, view),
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
          initial: DEFAULTS.numbers,
          get: () => modes.numbers,
          set: (on) => modes.set('numbers', on, view),
        },
        {
          kind: 'switch',
          key: 'markdown.numberEquations',
          label: 'Number equations',
          initial: DEFAULTS.equationNumbers,
          get: () => modes.equationNumbers,
          set: (on) => modes.set('equationNumbers', on, view),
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
          initial: DEFAULTS.rtl,
          get: () => modes.rtl,
          set: (on) => modes.set('rtl', on, view),
        },
      ],
    },
  ]
}
