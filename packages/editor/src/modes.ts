import { Compartment, EditorState, type Extension, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, Direction, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { quoteEnd } from '@orden/markdown/lead'
import { taskAt } from '@orden/markdown/tasks'
import { isExternal } from './external'
import { enclosingNamed } from './nodes'
import { fenceLanguage } from './languages'
import { livePreview } from './live-preview'
import { measureAgain } from './measure-again'
import { noReveal, quietMarks } from './live-preview/reveal'
import { numberEquations } from './live-preview/blocks'
import { numberHeadings } from './headings'
import { ordenMarkdownExtensions } from './markdown/extensions'
import { flushTableEdits } from './table/widget'
import { smartPunctuation } from './typography'
import { once } from './once'
import { lazyPart } from './lazy-part'
import { wrapSelection } from './wrap'
import { vimEffect, vimExtensions } from './vim'

const preview = new Compartment()
const marks = new Compartment()
const punctuation = new Compartment()
const language = new Compartment()
const equations = new Compartment()
const spelling = new Compartment()
const brackets = new Compartment()
const readOnly = new Compartment()
const headingNumbers = new Compartment()
const codeLineNumbers = new Compartment()
const direction = new Compartment()
let pairs = true
const completions = lazyPart(
  () => import('./completing'),
  (module) => module.completing(pairs),
)
export const loadCompletion = completions.load
export function completionExtensions(): Extension {
  void loadCompletion()
  return completions.extension()
}
function completionEffect(closeBrackets: boolean): StateEffect<unknown> {
  pairs = closeBrackets
  return completions.again()
}
const editorClass = (name: string): Extension => EditorView.editorAttributes.of({ class: name })
let markdownSupport: Extension | undefined
const markdownLanguageSupport = (): Extension =>
  (markdownSupport ??= markdown({
    base: markdownLanguage,
    codeLanguages: fenceLanguage,
    extensions: ordenMarkdownExtensions,
    addKeymap: false,
    pasteURLAsLink: false,
  }))
const PARSED_AT_MOST = 512 * 1024
const NO_LANGUAGE: Extension = []
export const tooLongToParse = (length: number): boolean => length > PARSED_AT_MOST
const seen = StateField.define<boolean>({ create: () => false, update: () => true })
const parseGuard = EditorState.transactionExtender.of((transaction) => {
  const was = transaction.startState
  const plain = tooLongToParse(transaction.newDoc.length)
  const crossed = plain !== tooLongToParse(was.doc.length)
  if (!crossed && was.field(seen, false) === true) return null
  return {
    effects: language.reconfigure(plain ? NO_LANGUAGE : markdownLanguageSupport()),
  }
})
export const modeExtensions = (length = 0, unwritable = false): Extension => [
  language.of(tooLongToParse(length) ? NO_LANGUAGE : markdownLanguageSupport()),
  seen,
  parseGuard,
  preview.of(previewFor(false)),
  marks.of(quietMarks.of(false)),
  punctuation.of(punctuationFor(false)),
  equations.of(numberEquations.of(false)),
  spelling.of(spellingFor(false)),
  brackets.of(bracketsFor(true)),
  readOnly.of(readOnlyFor(unwritable)),
  headingNumbers.of(headingNumbersFor(false)),
  codeLineNumbers.of(codeLineNumbersFor(false)),
  direction.of(directionFor(false)),
  vimExtensions(),
]
const readOnlyExtensions = (): Extension => [
  EditorView.editable.of(false),
  EditorState.readOnly.of(true),
  noReveal.of(true),
  EditorView.contentAttributes.of({ tabindex: '0' }),
  EditorView.editorAttributes.of({ class: 'orden-read-only' }),
  EditorState.changeFilter.of(isExternal),
]
const readOnlyFor = once((on: boolean): Extension => (on ? readOnlyExtensions() : []))
const previewFor = once((source: boolean): Extension => (source ? [] : livePreview()))
const punctuationFor = once((on: boolean): Extension => (on ? smartPunctuation() : []))
const headingNumbersFor = once((on: boolean): Extension =>
  on ? [editorClass('orden-numbered'), numberHeadings.of(true)] : [],
)
const codeLineNumbersFor = once((on: boolean): Extension => (on ? editorClass('orden-line-numbers') : []))
const bracketsFor = once((on: boolean): Extension => (on ? wrapSelection() : []))
const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u
const STRONG = /\p{L}/u
const OWN_DIRECTION = new Set(['FencedCode', 'CodeBlock', 'Table', 'FrontMatter', 'BlockMath'])
function firstStrong(text: string): Direction | null {
  for (const char of text) {
    if (RIGHT_TO_LEFT.test(char)) return Direction.RTL
    if (STRONG.test(char)) return Direction.LTR
  }
  return null
}
const CALLOUT_MARK = /^[ \t]*\[![^\]]*\][+-]?/
const HIDDEN_WRITING = /\[\[[^\]|]*\||:[\w+-]+:|\]\([^)]*\)|<[^>]*>/g
function shownText(line: string): string {
  const text = line.slice(quoteEnd(line))
  const words = text.slice(taskAt(text)?.marker ?? 0)
  return words.replace(CALLOUT_MARK, '').replace(HIDDEN_WRITING, ' ')
}
const keepsItsOwn = (state: EditorState, pos: number): boolean =>
  enclosingNamed(syntaxTree(state).resolveInner(pos, 1), OWN_DIRECTION) !== null
const asWritten = {
  [Direction.LTR]: Decoration.line({ attributes: { dir: 'ltr' } }),
  [Direction.RTL]: Decoration.line({ attributes: { dir: 'rtl' } }),
}
function directions(view: EditorView, base: Direction): DecorationSet {
  const { state } = view
  const marks = []
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos)
      const said = firstStrong(shownText(line.text))
      if (said !== null && said !== base && !keepsItsOwn(state, line.from)) marks.push(asWritten[said].range(line.from))
      if (line.to >= state.doc.length) break
      pos = line.to + 1
    }
  }
  return Decoration.set(marks)
}
function lineDirections(base: Direction): Extension {
  return [
    EditorView.perLineTextDirection.of(true),
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet
        constructor(view: EditorView) {
          this.decorations = directions(view, base)
        }
        update(update: ViewUpdate) {
          if (
            update.docChanged ||
            update.viewportChanged ||
            syntaxTree(update.startState) !== syntaxTree(update.state)
          ) {
            this.decorations = directions(update.view, base)
          }
        }
      },
      { decorations: (plugin) => plugin.decorations },
    ),
  ]
}
export const leftToRightLines = lineDirections(Direction.LTR)
const directionFor = once((rtl: boolean): Extension =>
  rtl
    ? [EditorView.contentAttributes.of({ dir: 'rtl' }), editorClass('orden-rtl'), lineDirections(Direction.RTL)]
    : [EditorView.contentAttributes.of({ dir: 'ltr' }), leftToRightLines],
)
const spellings = once((setting: string): Extension => {
  const language = setting.slice(setting.indexOf('|') + 1)
  return EditorView.contentAttributes.of({
    spellcheck: setting.startsWith('on|') ? 'true' : 'false',
    ...(language ? { lang: language } : {}),
  })
})
const spellingFor = (on: boolean, language?: string): Extension => spellings(`${on ? 'on' : 'off'}|${language ?? ''}`)
export interface ModeSettings {
  source: boolean
  readOnly: boolean
  quietMarks: boolean
  punctuation: boolean
  numbers: boolean
  lineNumbers: boolean
  rtl: boolean
  equationNumbers: boolean
  spellcheck: boolean
  dictionary?: string | undefined
  closeBrackets: boolean
  vim: boolean
}
export function modeEffects(settings: ModeSettings): StateEffect<unknown>[] {
  flushTableEdits()
  return [
    preview.reconfigure(previewFor(settings.source)),
    readOnly.reconfigure(readOnlyFor(settings.readOnly && !settings.source)),
    marks.reconfigure(quietMarks.of(settings.quietMarks)),
    punctuation.reconfigure(punctuationFor(settings.punctuation)),
    equations.reconfigure(numberEquations.of(settings.equationNumbers)),
    spelling.reconfigure(spellingFor(settings.spellcheck, settings.dictionary)),
    brackets.reconfigure(bracketsFor(settings.closeBrackets)),
    completionEffect(settings.closeBrackets),
    headingNumbers.reconfigure(headingNumbersFor(settings.numbers)),
    codeLineNumbers.reconfigure(codeLineNumbersFor(settings.lineNumbers)),
    direction.reconfigure(directionFor(settings.rtl)),
    vimEffect(settings.vim),
  ]
}
export function setEquationNumbers(view: EditorView, on: boolean) {
  view.dispatch({ effects: equations.reconfigure(numberEquations.of(on)) })
}
export function setSourceMode(view: EditorView, on: boolean) {
  flushTableEdits()
  view.dispatch({
    effects: on
      ? [preview.reconfigure(previewFor(true)), readOnly.reconfigure(readOnlyFor(false))]
      : preview.reconfigure(previewFor(false)),
  })
}
export function setReadOnlyMode(view: EditorView, on: boolean) {
  flushTableEdits()
  view.dispatch({
    effects: on
      ? [readOnly.reconfigure(readOnlyFor(true)), preview.reconfigure(previewFor(false))]
      : readOnly.reconfigure(readOnlyFor(false)),
  })
}
export function setQuietMarks(view: EditorView, on: boolean) {
  view.dispatch({ effects: marks.reconfigure(quietMarks.of(on)) })
}
export function setSmartPunctuation(view: EditorView, on: boolean) {
  view.dispatch({ effects: punctuation.reconfigure(punctuationFor(on)) })
}
export function setHeadingNumbers(view: EditorView, on: boolean) {
  view.dispatch({ effects: headingNumbers.reconfigure(headingNumbersFor(on)) })
}
export function setCodeLineNumbers(view: EditorView, on: boolean) {
  view.dispatch({ effects: codeLineNumbers.reconfigure(codeLineNumbersFor(on)) })
}
export function setMeasure(view: EditorView, rem: number) {
  view.dom.style.setProperty('--measure', `${rem}rem`)
  remeasure(view)
}
export function setLineHeight(view: EditorView, height: number) {
  view.dom.style.setProperty('--leading-content', String(height))
  remeasure(view)
}
export function remeasure(view: EditorView) {
  if (view.dom.isConnected) measureAgain(view)
}
export function setSpellcheck(view: EditorView, on: boolean, language?: string) {
  view.dispatch({ effects: spelling.reconfigure(spellingFor(on, language)) })
}
export function setCloseBrackets(view: EditorView, on: boolean) {
  view.dispatch({ effects: [brackets.reconfigure(bracketsFor(on)), completionEffect(on)] })
}
export function setRightToLeft(view: EditorView, on: boolean) {
  view.dispatch({ effects: direction.reconfigure(directionFor(on)) })
}
