import { type ImageNotes, imageNotes, imageResolver } from '../images'
import { syntaxTree } from '@codemirror/language'
import { type EditorState, type Line, type Range, StateEffect, type Text } from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  type WidgetType,
} from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { askingAt, asksMoved } from '../ai/run'
import { concealable, hide, meta } from './conceal'
import { blockDecorations, equationsOf, numberEquations } from './blocks'
import { dragging } from './dragging'
import { blockMarkRevealed, lineRevealed, noReveal, overlaps, quietMarks, revealed } from './reveal'
import { MathWidget, RENDERED_LANGUAGES } from './render'
import { mathsOf } from '../markdown/maths'
import { emojiFor } from '../emoji'
import { HEADING_LEVEL, headingNumbersOf, numberHeadings } from '../headings'
import { fenceCaption, fenceCode, fenceLanguage } from '../fence'
import { bareHref, bareTarget, hrefOf, linkDestination, linkTitle } from '../links'
import { enclosingNamed, linkAddress, linkBrackets } from '../nodes'
import { tagTitle } from '../tag-press'
import { calloutOf, writtenRightToLeft } from '@orden/markdown/callouts'
import { readChart } from '@orden/markdown/chart-read'
import { onEngines } from '@orden/markdown/engines'
import { readHighlight } from '@orden/markdown/highlights'
import { blockIdOf, embedKind, linkTarget } from '@orden/markdown/links'
import { type LinkSpan, noteLinkOfNode, wikilinkOfNode } from '../wikilink/at'
import { drawnAsLink, embedOfBlock, EmbedImageWidget, EmbedMediaWidget } from '../wikilink/embed'
import { noteLinkTitle } from '../wikilink/follow'
import { trustChanged } from '../markup'
import { archivedLink, noteIndex, resolves } from '../wikilink/notes'
import { iframeCard, webCard } from '@orden/markdown/web-embed'
import { ImageWidget, imageOfNode, imageRevealed } from './image'
import { WebEmbedWidget } from './web'
import { referenceOf } from './definitions'
import { door } from '@orden/markdown/door'
import {
  BulletWidget,
  CalloutWidget,
  CheckboxWidget,
  EmojiWidget,
  FenceHeaderWidget,
  PageBreakWidget,
  RuleWidget,
} from './widgets'

const LINE_CLASS: Record<string, string> = {
  Table: 'orden-table',
  FrontMatter: 'orden-frontmatter',
  FootnoteDef: 'orden-footnote',
  DefinitionDetail: 'orden-definition',
  AbbrevDef: 'orden-abbrev',
}
for (const [name, level] of Object.entries(HEADING_LEVEL)) LINE_CLASS[name] = `orden-h${level}`
const LINKED = new Set(['Link', 'Image', 'Wikilink'])
class Decorator {
  private readonly marks: Range<Decoration>[] = []
  private readonly hidden: Range<Decoration>[] = []
  private readonly lineClasses = new Map<number, Set<string>>()
  private readonly lineAttrs = new Map<number, Record<string, string>>()
  private readonly claimed: { from: number; to: number }[] = []
  private readonly unlinked = new Set<number>()
  constructor(private readonly state: EditorState) {}
  build(ranges: readonly { from: number; to: number }[]) {
    const visited = new Map<string, boolean>()
    for (const { from, to } of ranges) {
      syntaxTree(this.state).iterate({
        from,
        to,
        enter: (node) => {
          if (ranges.length < 2) return this.visit(node.node)
          const key = `${node.name}:${node.from}:${node.to}`
          const seen = visited.get(key)
          if (seen !== undefined) return seen
          const deeper = this.visit(node.node)
          visited.set(key, deeper)
          return deeper
        },
      })
    }
    for (const { from, to } of ranges) this.blockNames(from, to)
    const lines: Range<Decoration>[] = []
    for (const [pos, classes] of this.lineClasses) {
      const attributes = this.lineAttrs.get(pos)
      const className = [...classes].join(' ')
      lines.push(Decoration.line(attributes ? { class: className, attributes } : { class: className }).range(pos))
    }
    const doc = this.state.doc
    const oneLine = (range: Range<Decoration>) => doc.lineAt(range.from).number === doc.lineAt(range.to).number
    const hidden = this.hidden.filter(oneLine)
    const faded = this.hidden
      .filter((range) => range.value === hide && !oneLine(range))
      .map((range) => meta.range(range.from, range.to))
    return {
      decorations: Decoration.set([...lines, ...this.marks, ...faded, ...hidden], true),
      atomic: Decoration.set(hidden, true),
    }
  }
  private visit(node: SyntaxNode): boolean {
    const name = node.name
    const lineClass = LINE_CLASS[name]
    if (lineClass) {
      if (HEADING_LEVEL[name] && !this.spaced(node.firstChild)) return false
      if (name === 'Table' && this.drawnFrom(node.from)) return false
      this.markLines(node, lineClass, false, this.headingNumber(node))
      return name !== 'FrontMatter'
    }
    switch (name) {
      case 'Blockquote':
        this.blockquote(node)
        return true
      case 'FencedCode':
        return this.fence(node)
      case 'CodeBlock':
        this.markLines(node, 'orden-code')
        this.numberLines(node.from, node.to, false)
        return true
      case 'ListItem':
        this.markLines(node, 'orden-li', true)
        this.commentFields(this.state.doc.lineAt(node.from))
        return true
      case 'HeaderMark':
        this.conceal(node.from, this.eatSpace(node.to), blockMarkRevealed(this.state, node))
        return true
      case 'QuoteMark': {
        const spaced = /^[ \t]/.test(this.state.doc.sliceString(node.to, node.to + 1))
        this.conceal(node.from, node.to + (spaced ? 1 : 0), blockMarkRevealed(this.state, node))
        return true
      }
      case 'CodeMark':
        this.conceal(node.from, node.to, revealed(this.state, node))
        return true
      case 'ListMark':
        this.listMark(node)
        return true
      case 'TaskMarker':
        this.taskMarker(node)
        return true
      case 'HorizontalRule':
        this.inlineWidget(node, new RuleWidget(), lineRevealed(this.state, node.from))
        return true
      case 'Image':
        return this.image(node)
      case 'HTMLTag':
      case 'HTMLBlock':
        return this.htmlImage(node)
      case 'Comment':
      case 'CommentBlock':
      case 'PercentComment': {
        const to = this.commentEnd(node)
        this.conceal(node.from, to, overlaps(this.state, node.from, to))
        return false
      }
      case 'Emoji':
        return this.emoji(node)
      case 'InlineMath':
        return this.inlineMath(node)
      case 'BlockMath':
        return this.blockMath(node)
      case 'CodeInfo':
        this.conceal(node.from, node.to, revealed(this.state, node))
        return true
      case 'Escape':
        this.conceal(node.from, node.from + 1, overlaps(this.state, node.from, node.to))
        return true
      case 'TableDelimiter':
        this.tableDelimiter(node)
        return true
      case 'InlineCode':
        this.marks.push(Decoration.mark({ class: 'orden-inline-code' }).range(node.from, node.to))
        return true
      case 'Link':
        this.link(node)
        return true
      case 'Wikilink':
        return this.wikilink(node)
      case 'Hashtag':
        this.tag(node)
        return false
      case 'URL':
        if (concealable(node)) this.conceal(node.from, node.to, revealed(this.state, node))
        else if (!this.inLinkWords(node)) {
          const written = this.state.doc.sliceString(node.from, node.to)
          const bare = node.parent?.name !== 'Autolink'
          const after = this.state.doc.sliceString(node.to, node.to + 1)
          const target = bare ? bareTarget(written, after) : written
          this.linkText(node.from, node.to, bareHref(target))
        }
        return true
      case 'Highlight':
        this.highlight(node)
        return true
      case 'Subscript':
        this.marks.push(Decoration.mark({ class: 'orden-sub' }).range(node.from, node.to))
        return true
      case 'Superscript':
        this.marks.push(Decoration.mark({ class: 'orden-sup' }).range(node.from, node.to))
        return true
      default:
        if (node.name === 'LinkMark' && node.parent && this.unlinked.has(node.parent.from)) {
          return true
        }
        if (concealable(node)) this.conceal(node.from, node.to, revealed(this.state, node))
        return true
    }
  }
  private inLinkWords(url: SyntaxNode): boolean {
    const link = url.parent
    if (link?.name !== 'Link' && link?.name !== 'Image') return false
    return !this.unlinked.has(link.from)
  }
  private link(node: SyntaxNode) {
    const brackets = linkBrackets(node)
    if (!brackets) return
    const { open, close } = brackets
    const note = noteLinkOfNode(this.state, node)
    if (note) {
      this.noteLink(note, open.to, close.from)
      return
    }
    const url = linkAddress(node)
    if (url || node.getChildren('LinkMark').length > 2) {
      const target = url ? linkDestination(this.state.doc.sliceString(url.from, url.to)) : ''
      this.linkText(open.to, close.from, target)
      return
    }
    const reference = referenceOf(this.state, node)
    if (!reference) return
    if (reference.target === undefined) {
      this.unlinked.add(node.from)
      return
    }
    const { label, target } = reference
    if (label) this.conceal(label.from, label.to, overlaps(this.state, node.from, node.to))
    this.linkText(open.to, close.from, target)
  }
  private wikilink(node: SyntaxNode): boolean {
    const link = wikilinkOfNode(this.state, node)
    if (!link) return true
    const shown = overlaps(this.state, node.from, node.to)
    if (link.embed && !shown) {
      const kind = embedKind(link.target)
      if (kind === 'image') {
        this.inlineWidget(node, new EmbedImageWidget(link, this.state.facet(imageResolver)(link.target)), false)
        return false
      }
      if (kind === 'audio' || kind === 'video') {
        this.inlineWidget(node, new EmbedMediaWidget(link, kind, this.state.facet(imageResolver)(link.target)), false)
        return false
      }
      const block = embedOfBlock(this.state, node.from, node.to)
      if (block && !drawnAsLink(this.state, block)) return false
    }
    const open = node.firstChild
    const close = open?.nextSibling
    if (!open || !close) return true
    this.conceal(open.from, open.to, shown)
    this.conceal(close.from, close.to, shown)
    this.noteLink(link, open.to, close.from)
    return false
  }
  private noteLink(link: LinkSpan, from: number, to: number) {
    if (from >= to) return
    const index = this.state.facet(noteIndex)
    const missing = !resolves(index, link, link.kind)
    const archived = !missing && archivedLink(index, link, link.kind)
    this.marks.push(
      Decoration.mark({
        class: missing ? 'orden-link orden-link-missing' : archived ? 'orden-link orden-link-archived' : 'orden-link',
        attributes: { 'data-note': linkTarget(link), title: noteLinkTitle(link, missing) },
      }).range(from, to),
    )
  }
  private tag(node: SyntaxNode) {
    if (enclosingNamed(node, LINKED)) return
    const said = {
      'data-tag': this.state.doc.sliceString(node.from + 1, node.to),
      spellcheck: 'false',
    }
    const title = tagTitle(this.state)
    this.marks.push(
      Decoration.mark({
        class: overlaps(this.state, node.from, node.to) ? 'tag is-open' : 'tag',
        attributes: title ? { ...said, title } : said,
      }).range(node.from, node.to),
    )
  }
  private linkText(from: number, to: number, target: string) {
    if (from >= to) return
    const href = hrefOf(target)
    const spec = href
      ? { class: 'orden-link', attributes: { 'data-href': href, title: linkTitle(href) } }
      : { class: 'orden-link' }
    this.marks.push(Decoration.mark(spec).range(from, to))
  }
  private static readonly VERBATIM = ['orden-code', 'orden-frontmatter', 'orden-math-source']
  private blockNames(from: number, to: number) {
    const doc = this.state.doc
    for (const line of linesBetween(doc, from, to)) {
      const classes = this.lineClasses.get(line.from)
      if (classes && Decorator.VERBATIM.some((one) => classes.has(one))) continue
      const id = blockIdOf(line.text)
      if (!id) continue
      const end = line.from + line.text.trimEnd().length
      const caret = end - id.length - 1
      const before = doc.sliceString(caret - 1, caret)
      const start = before === ' ' || before === '\t' ? caret - 1 : caret
      this.conceal(start, end, lineRevealed(this.state, line.from))
    }
  }
  private isClaimed(from: number, to: number): boolean {
    return this.claimed.some((range) => from >= range.from && to <= range.to)
  }
  private conceal(from: number, to: number, show: boolean) {
    if (from >= to || this.isClaimed(from, to)) return
    if (show) this.marks.push(meta.range(from, to))
    else this.hidden.push(hide.range(from, to))
  }
  private highlight(node: SyntaxNode) {
    const open = node.firstChild
    const close = node.lastChild
    if (!open || !close || open.name !== 'HighlightMark' || close.name !== 'HighlightMark') return
    const inner = this.state.doc.sliceString(open.to, close.from)
    const { colour, from } = readHighlight(inner)
    this.marks.push(Decoration.mark({ class: `orden-highlight ${colour.className}`.trim() }).range(node.from, node.to))
    if (colour.className === '') return
    this.conceal(open.to, open.to + from, overlaps(this.state, node.from, node.to))
  }
  private commentEnd(node: SyntaxNode): number {
    if (node.name !== 'CommentBlock') return node.to
    const text = this.state.doc.sliceString(node.from, node.to)
    const closed = text.indexOf('-->')
    return closed < 0 ? node.to : node.from + closed + 3
  }
  private iframeEnd(node: SyntaxNode): number {
    const text = this.state.doc.sliceString(node.from, node.to)
    const closed = /<\/iframe\s*>/i.exec(text)
    if (closed) return node.from + closed.index + closed[0].length
    const tag = /^<iframe\b[^>]*>/i.exec(text)
    return tag ? node.from + tag[0].length : node.to
  }
  private inlineWidget(node: { from: number; to: number }, widget: WidgetType, show: boolean) {
    if (show || node.from >= node.to || this.isClaimed(node.from, node.to)) return
    this.hidden.push(Decoration.replace({ widget }).range(node.from, node.to))
  }
  private blockquote(node: SyntaxNode) {
    this.markLines(node, 'orden-quote')
    const first = this.state.doc.lineAt(node.from)
    const opened = first.text.indexOf('[!')
    const found = opened < 0 ? null : calloutOf(first.text.slice(opened))
    if (!found) return
    const doc = this.state.doc
    const lines = [...linesBetween(doc, node.from, Math.min(node.to, doc.length))]
    const outer = this.lineClasses.get(first.from)
    if (outer?.has('orden-callout')) {
      const look = [...outer].find((one) => one.startsWith('orden-callout-'))?.slice('orden-callout-'.length)
      const style = look ? { style: `--callout-outer:var(--callout-${look})` } : undefined
      this.markLines(node, 'orden-box-inner', false, style)
    }
    for (const line of lines) {
      const classes = this.lineClasses.get(line.from)
      for (const one of classes ?? []) if (one.startsWith('orden-callout-')) classes?.delete(one)
    }
    this.markLines(node, 'orden-callout')
    if (found.look) this.markLines(node, `orden-callout-${found.look}`)
    const from = first.from + opened
    const to = first.from + first.text.indexOf(']', opened) + 1 + (found.foldable ? 1 : 0)
    const rtl = writtenRightToLeft(doc.sliceString(to, Math.min(node.to, doc.length)))
    this.markLines(node, '', false, { 'data-callout': found.type, dir: rtl ? 'rtl' : 'ltr' })
    this.addLineClass(first.from, 'orden-box-head')
    if (found.foldable) this.addLineClass(first.from, 'orden-box-foldable')
    const last = lines.at(-1)
    const foot = last && this.shownFrom(last)
    if (foot !== undefined && outer?.has('orden-callout') && this.lineClasses.get(foot)?.has('orden-box-foot')) {
      this.addLineClass(foot, 'orden-box-close')
    }
    if (foot !== undefined) this.addLineClass(foot, 'orden-box-foot')
    this.claimed.push({ from, to })
    if (lineRevealed(this.state, first.from)) this.marks.push(meta.range(from, to))
    else {
      const widget = new CalloutWidget(found.type, found.look, found.title ? '' : found.label)
      this.hidden.push(Decoration.replace({ widget }).range(from, to))
    }
  }
  private drawnFrom(from: number): boolean {
    let drawn = false
    this.state.field(blockDecorations, false)?.decorations.between(from, from, (start) => {
      if (start === from) drawn = true
    })
    return drawn
  }
  private shownFrom(line: Line): number {
    let from = line.from
    this.state.field(blockDecorations, false)?.decorations.between(line.from, line.from, (start, end, value) => {
      if (start < line.from && end >= line.from && !(value.spec as { block?: boolean }).block)
        from = this.state.doc.lineAt(start).from
    })
    return from
  }
  private fence(node: SyntaxNode): boolean {
    const language = fenceLanguage(this.state, node)
    const drawn =
      RENDERED_LANGUAGES.has(language) && (language !== 'chart' || readChart(fenceCode(this.state, node)) !== null)
    if (drawn && !overlaps(this.state, node.from, node.to)) return false
    this.markLines(node, 'orden-code')
    const doc = this.state.doc
    const open = doc.lineAt(node.from)
    this.addLineClass(open.from, 'orden-code-open')
    this.addLineClass(doc.lineAt(node.to).from, 'orden-code-close')
    this.numberLines(node.from, node.to, true)
    const info = node.getChild('CodeInfo')
    const mark = node.firstChild
    const infoFrom = info ? info.from : (mark?.to ?? open.to)
    this.marks.push(
      Decoration.widget({
        widget: new FenceHeaderWidget(
          language,
          overlaps(this.state, node.from, node.to) ? '' : fenceCaption(this.state, node),
          infoFrom,
          infoFrom + language.length,
          open.from,
          askingAt(this.state, open.from),
        ),
        side: 1,
      }).range(open.to),
    )
    return true
  }
  private inlineMath(node: SyntaxNode): boolean {
    if (overlaps(this.state, node.from, node.to)) return true
    const { tex, display } = mathsOf((from, to) => this.state.doc.sliceString(from, to), node)
    this.inlineWidget(node, new MathWidget(tex, display, undefined, equationsOf(this.state).labels), false)
    return false
  }
  private blockMath(node: SyntaxNode): boolean {
    if (overlaps(this.state, node.from, node.to)) {
      this.markLines(node, 'orden-math-source')
      return true
    }
    return false
  }
  private listMark(node: SyntaxNode) {
    if (node.parent?.getChild('Task') || !this.spaced(node)) return
    const ordered = /\d/.test(this.state.doc.sliceString(node.from, node.to))
    if (ordered) {
      this.marks.push(Decoration.mark({ class: 'orden-ordered-mark' }).range(node.from, node.to))
      return
    }
    this.inlineWidget(node, new BulletWidget(this.depth(node)), false)
  }
  private taskMarker(node: SyntaxNode) {
    const checked = /x/i.test(this.state.doc.sliceString(node.from, node.to))
    const listMark = node.parent?.parent?.getChild('ListMark')
    if (listMark) this.conceal(listMark.from, this.eatSpace(listMark.to), false)
    const box = Decoration.replace({ widget: new CheckboxWidget(checked) })
    this.hidden.push(box.range(node.from, this.eatSpace(node.to)))
    if (checked) this.addLineClass(this.state.doc.lineAt(node.from).from, 'orden-task-done')
    this.taskFields(this.state.doc.lineAt(node.from))
  }
  private taskFields(line: Line) {
    const index = this.state.facet(noteIndex)
    const drawn = chipsFor(line.text)?.taskDrawing(line.text, index.dueReads ?? 'start')
    if (!drawn || !chips) return
    const shown = lineRevealed(this.state, line.from)
    for (const span of drawn.hide) this.conceal(line.from + span.from, line.from + span.to, shown)
    if (shown || !drawn.chips.length) return
    this.marks.push(
      Decoration.widget({
        widget: new chips.TaskChipsWidget(drawn.chips),
        side: 1,
      }).range(line.to),
    )
  }
  private commentFields(line: Line) {
    if (!line.text.includes('::')) return
    const drawn = chipsFor(line.text)?.commentDrawing(line.text)
    if (!drawn || !chips) return
    const shown = lineRevealed(this.state, line.from)
    for (const span of drawn.hide) this.conceal(line.from + span.from, line.from + span.to, shown)
    if (shown) return
    this.marks.push(Decoration.widget({ widget: new chips.CommentChipsWidget(drawn.chips), side: 1 }).range(line.to))
  }
  private image(node: SyntaxNode): boolean {
    if (imageRevealed(this.state, node.from, node.to)) return true
    const image = imageOfNode(this.state, node)
    if (!image) return !!linkAddress(node)
    const card = webCard(image.src)
    if (card) {
      this.inlineWidget(node, new WebEmbedWidget(card), false)
      return false
    }
    const address = this.state.facet(imageResolver)(image.src)
    this.inlineWidget(node, new ImageWidget(image, address, this.state.facet(imageNotes)?.note(address) ?? null), false)
    return false
  }
  private underline(node: SyntaxNode): boolean {
    if (!/^<u\s*>$/i.test(this.state.doc.sliceString(node.from, node.to))) return false
    let depth = 0
    for (let next = node.nextSibling; next; next = next.nextSibling) {
      if (next.name !== 'HTMLTag') continue
      const tag = this.state.doc.sliceString(next.from, next.to)
      if (/^<u\s*>$/i.test(tag)) depth++
      if (!/^<\/u\s*>$/i.test(tag)) continue
      if (depth > 0) {
        depth--
        continue
      }
      const shown = overlaps(this.state, node.from, next.to)
      this.conceal(node.from, node.to, shown)
      this.conceal(next.from, next.to, shown)
      this.claimed.push({ from: next.from, to: next.to })
      if (node.to < next.from) this.marks.push(Decoration.mark({ class: 'orden-underline' }).range(node.to, next.from))
      return true
    }
    return false
  }
  private htmlImage(node: SyntaxNode): boolean {
    if (this.isClaimed(node.from, node.to)) return true
    if (node.name === 'HTMLTag' && this.underline(node)) return true
    const tag = this.state.doc.sliceString(node.from, node.to)
    if (/page-break-(after|before)\s*:\s*always/i.test(tag)) {
      if (overlaps(this.state, node.from, node.to)) return true
      this.inlineWidget(node, new PageBreakWidget(), false)
      return false
    }
    const framed = iframeCard(tag)
    if (framed) {
      const closer = node.name === 'HTMLTag' ? this.closingIframe(node) : null
      if (overlaps(this.state, node.from, closer?.to ?? node.to)) return true
      const end = node.name === 'HTMLBlock' ? this.iframeEnd(node) : node.to
      this.inlineWidget({ from: node.from, to: end }, new WebEmbedWidget(framed), false)
      if (closer) {
        this.conceal(closer.from, closer.to, false)
        this.claimed.push({ from: closer.from, to: closer.to })
      }
      return false
    }
    return this.image(node)
  }
  private closingIframe(node: SyntaxNode): SyntaxNode | null {
    for (let next = node.nextSibling; next; next = next.nextSibling) {
      if (next.name !== 'HTMLTag') continue
      const tag = this.state.doc.sliceString(next.from, next.to)
      return /^<\/iframe\s*>$/i.test(tag) ? next : null
    }
    return null
  }
  private emoji(node: SyntaxNode): boolean {
    if (overlaps(this.state, node.from, node.to)) return true
    const shortcode = this.state.doc.sliceString(node.from + 1, node.to - 1)
    const character = emojiFor(shortcode)
    if (!character) return true
    this.inlineWidget(node, new EmojiWidget(character), false)
    return false
  }
  private tableDelimiter(node: SyntaxNode) {
    this.marks.push(Decoration.mark({ class: 'orden-table-pipe' }).range(node.from, node.to))
  }
  private spaced(mark: SyntaxNode | null): boolean {
    return !!mark && /[ \t]/.test(this.state.doc.sliceString(mark.to, mark.to + 1))
  }
  private eatSpace(pos: number): number {
    const doc = this.state.doc
    const line = doc.lineAt(pos)
    let end = pos
    while (end < line.to && doc.sliceString(end, end + 1) === ' ') end++
    return end
  }
  private depth(node: SyntaxNode): number {
    let depth = 0
    for (let parent = node.parent; parent; parent = parent.parent) if (parent.name === 'BulletList') depth++
    return Math.max(depth - 1, 0)
  }
  private addLineClass(pos: number, className: string) {
    const classes = this.lineClasses.get(pos) ?? new Set<string>()
    classes.add(className)
    this.lineClasses.set(pos, classes)
  }
  private addLineAttrs(pos: number, attrs: Record<string, string>) {
    const carried = this.lineAttrs.get(pos)
    if (carried?.style && attrs.style) Object.assign(carried, attrs, { style: `${carried.style};${attrs.style}` })
    else if (carried) Object.assign(carried, attrs)
    else this.lineAttrs.set(pos, { ...attrs })
  }
  private numberLines(from: number, to: number, fenced: boolean) {
    const doc = this.state.doc
    const opening = doc.lineAt(from).number
    const closing = doc.lineAt(Math.min(to, doc.length)).number
    const first = fenced ? opening + 1 : opening
    const last = fenced ? closing - 1 : closing
    const digits = String(Math.max(last - first + 1, 1)).length
    for (let number = opening; number <= closing; number++) {
      const line = doc.line(number)
      this.addLineAttrs(line.from, { style: `--code-digits:${digits}` })
      if (number < first || number > last) continue
      this.addLineAttrs(line.from, { 'data-code-number': String(number - first + 1) })
    }
  }
  private headingNumber(node: SyntaxNode): Record<string, string> | undefined {
    const number = headingNumbersOf(this.state).get(node.from)
    return number === undefined ? undefined : { 'data-heading-number': number }
  }
  private markLines(node: SyntaxNode, className: string, firstOnly = false, attrs?: Record<string, string>) {
    const doc = this.state.doc
    const last = firstOnly ? node.from : Math.min(node.to, doc.length)
    for (const line of linesBetween(doc, node.from, last)) {
      if (className) this.addLineClass(line.from, className)
      if (attrs) this.addLineAttrs(line.from, attrs)
    }
  }
}
let chips: typeof import('./task-chips') | null = null
const chipsLanded = new Set<() => void>()
const fetchChips = door(async () => {
  chips = await import('./task-chips')
  for (const landed of [...chipsLanded]) landed()
})
export const loadTaskChips: () => Promise<void> = fetchChips
const FIELD = /[📅📆🗓⏳⌛🛫➕✅❌🔺⏫🔼🔽⏬🔁🏁🆔⛔]|::/u
function chipsFor(line: string): typeof chips {
  if (!FIELD.test(line)) return null
  if (!chips) void fetchChips()
  return chips
}
function* linesBetween(doc: Text, from: number, to: number): Generator<Line> {
  for (let pos = from; pos <= to;) {
    const line = doc.lineAt(pos)
    yield line
    if (line.to >= doc.length) break
    pos = line.to + 1
  }
}
export function buildDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[] = [{ from: 0, to: state.doc.length }],
) {
  return new Decorator(state).build(ranges)
}
const enginesLanded = StateEffect.define()
const COMPOSITION_SETTLES = 50
export const livePreviewDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    atomic: DecorationSet
    private behind = false
    private readonly stopWaiting: () => void
    private notes: ImageNotes | null = null
    private stopNotes: () => void = () => undefined
    constructor(view: EditorView) {
      const built = buildDecorations(view.state, view.visibleRanges)
      this.decorations = built.decorations
      this.atomic = built.atomic
      const landed = () => view.dispatch({ effects: enginesLanded.of(null) })
      const stopEngines = onEngines(landed)
      chipsLanded.add(landed)
      this.stopWaiting = () => {
        stopEngines()
        chipsLanded.delete(landed)
      }
      this.hearNotes(view)
    }
    private hearNotes(view: EditorView) {
      const notes = view.state.facet(imageNotes)
      if (notes === this.notes) return
      this.stopNotes()
      this.notes = notes
      this.stopNotes = notes ? notes.heard(() => view.dispatch({ effects: enginesLanded.of(null) })) : () => undefined
    }
    destroy() {
      this.behind = false
      this.stopWaiting()
      this.stopNotes()
    }
    update(update: ViewUpdate) {
      if (update.startState.facet(imageNotes) !== update.state.facet(imageNotes)) this.hearNotes(update.view)
      const held = update.state.field(dragging, false)
      const released = update.startState.field(dragging, false) && !held
      const settled = update.selectionSet && !held
      const reparsed = syntaxTree(update.state) !== syntaxTree(update.startState)
      const asked = asksMoved(update.startState, update.state)
      const sealed =
        update.startState.facet(noReveal) !== update.state.facet(noReveal) ||
        update.startState.facet(quietMarks) !== update.state.facet(quietMarks) ||
        update.startState.facet(numberEquations) !== update.state.facet(numberEquations) ||
        update.startState.facet(numberHeadings) !== update.state.facet(numberHeadings) ||
        update.startState.facet(noteIndex) !== update.state.facet(noteIndex) ||
        trustChanged(update.startState, update.state)
      const landed = update.transactions.some((one) => one.effects.some((effect) => effect.is(enginesLanded)))
      if (
        update.docChanged ||
        update.viewportChanged ||
        settled ||
        released ||
        reparsed ||
        sealed ||
        asked ||
        landed ||
        this.behind
      ) {
        this.rebuild(update)
      }
    }
    private rebuild(update: ViewUpdate) {
      if (update.view.compositionStarted) {
        this.decorations = this.decorations.map(update.changes)
        this.atomic = this.atomic.map(update.changes)
        this.behind = true
        return
      }
      const built = buildDecorations(update.view.state, update.view.visibleRanges)
      this.decorations = built.decorations
      this.atomic = built.atomic
      this.behind = false
    }
    catchUp(view: EditorView) {
      if (this.behind && !view.compositionStarted) view.dispatch({})
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    eventObservers: {
      compositionend(_event, view) {
        setTimeout(() => this.catchUp(view), COMPOSITION_SETTLES)
      },
    },
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomic ?? Decoration.none),
  },
)
