import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { tags } from '@lezer/highlight'

export interface CodePalette {
  keyword: string
  string: string
  number: string
  comment: string
  function: string
  type: string
  punctuation: string
  property: string
}
export const CODE_PALETTE: CodePalette = {
  keyword: 'var(--accent)',
  string: 'var(--success)',
  number: 'var(--syntax-number, #e0a233)',
  comment: 'var(--muted)',
  function: 'var(--syntax-function, #4a8df6)',
  type: 'var(--syntax-type, #3fcf8e)',
  punctuation: 'var(--muted-strong)',
  property: 'var(--syntax-property, #7c6bf5)',
}
const codeHighlightStyle = (palette: CodePalette) =>
  HighlightStyle.define([
    { tag: tags.keyword, color: palette.keyword },
    { tag: [tags.string, tags.special(tags.string)], color: palette.string },
    { tag: [tags.number, tags.bool, tags.null], color: palette.number },
    {
      tag: [tags.comment, tags.lineComment, tags.blockComment],
      color: palette.comment,
      fontStyle: 'italic',
    },
    { tag: tags.definition(tags.variableName), color: palette.property },
    { tag: [tags.function(tags.variableName), tags.labelName], color: palette.function },
    { tag: [tags.typeName, tags.className, tags.namespace], color: palette.type },
    { tag: [tags.operator, tags.punctuation], color: palette.punctuation },
    { tag: tags.propertyName, color: palette.property },
    { tag: tags.invalid, color: 'var(--danger)' },
    { tag: tags.inserted, color: 'var(--success)' },
    { tag: tags.deleted, color: 'var(--danger)' },
  ])
export const codeHighlighting: Extension = syntaxHighlighting(codeHighlightStyle(CODE_PALETTE))
