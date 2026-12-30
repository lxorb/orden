export { caretInSight, carryIntoEditors, createEditor, editorState, type StateOptions } from './editor'
export { HeldState } from './held'
export { parsedOnScreen } from './parse-ahead'
export { agentsOf, type Peer, remoteCarets, setAgents, setPeers } from './carets'
export {
  type Caret,
  type DocView,
  documentOf,
  type Heard,
  type InWords,
  inWords,
  letGo,
  type Mark,
  redoEdit,
  SharedDoc,
  sharing,
  undoEdit,
  typedOver,
} from './shared'
export { canRun, inCell, type Landing, later, runHere, runSpec, type WritingCommand } from './writing'
export { type AiAsk, setAiRunner } from './ai/run'
export { calloutSign, insertAiBlock, setCalloutSign } from './commands'
export {
  type FindAsk,
  findFirst,
  findNext,
  findPrevious,
  type FindSpec,
  findReady,
  findTally,
  type FindTally,
  loadFind,
  markMatches,
  NO_FIND,
  NO_TALLY,
  openFind,
  openReplace,
  replaceEverywhere,
  replaceHere,
  selectEveryMatch,
  setFind,
} from './find'
export { type FoldLines, foldLines, sameFolds } from './fold'
export { setHighlightColour, toggleHighlight } from './marking'
export { loadLineCommands } from './line-door'
export { pasteHere } from './paste'
export { editableCellAt, pasteIntoCell } from './table/widget'
export { CODE_PALETTE } from './code-theme'
export type { BlockKind } from './block/span'
export type { BlockShape } from './block/shape'
export { landed, landOnLine } from './landing'
export type { OnSight } from './sight'
export { setCaretClock } from './selection/layer'
export { selectedImage } from './live-preview/image/selection'
export { type CarriedFiles, wordsBesidePicture } from './images'
export { type LinkPress, modifier as linkModifier, ModifierMark } from './links'
export { asksToFollow, followAnchor, keepAnchors } from './wikilink/follow'
export {
  type FileDrawing,
  linkNameAt,
  type LinkWrite,
  about as linkAbout,
  type NoteIndex,
  type PlacedIndex,
  noteIndexExtension,
  type NoteJump,
  type NoteOpener,
  type NoteRef,
  resolveFile,
  resolveNote,
  resolveRelative,
  noteIndexEffect,
  type PeopleHere,
  type PersonOffered,
  sourceHere,
  setNoteIndex,
  type SpaceBlock,
  type SpaceTag,
} from './wikilink/notes'
export { trustedMarkupEffect } from './markup'
export { keptCoverEffect } from './live-preview/kept-cover'
export { intoText } from './note-title'
export { type PreviewNote } from './wikilink/hover'
export { renderNote } from './wikilink/preview'
export { setBlocks, setListScrollbar, type SlashBlock } from './slash'
export { embedClicks, loadEmbed } from './web-frame'
export { setSnippets, snippets } from './snippets'
export {
  modeEffects,
  type ModeSettings,
  tooLongToParse,
  setLineHeight,
  setMeasure,
  setModes,
  remeasure,
  setReadOnlyMode,
  setSourceMode,
} from './modes'
export { flushTableEdits, tableLinkAt, tableMenuAt } from './table/widget'
export type { TableIcon } from './table/menu'
export { editorBindings, keylessCommands } from './keymap'
export { type BindingSpec, defaultKeyFor, type KeyOverrides, setShortcutKeys, shortcutEffect } from './shortcuts'
export { caretLine, leadOf, placeAt, showLine, type Spot, spotOf, TOP, topLine, toSpot } from './scroll'
export { EditorView } from '@codemirror/view'
export { ChangeSet, EditorSelection, EditorState, StateEffect, Text } from '@codemirror/state'
export type { StateCommand, Transaction, TransactionSpec } from '@codemirror/state'
