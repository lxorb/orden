import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  type FileChild,
  Footer,
  FootnoteReferenceRun,
  Header,
  HeadingLevel,
  HighlightColor,
  type INumberingOptions,
  type IParagraphPropertiesOptions,
  type ISectionPropertiesOptions,
  type IRunPropertiesOptions,
  type IStylesOptions,
  ImageRun,
  LevelFormat,
  LineRuleType,
  Math as Maths,
  PageBreak,
  PageOrientation,
  Packer,
  Paragraph,
  type ParagraphChild,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'
import { fromBase64 } from '../../platform/src/api'
import type { PaperTwips } from '../../files-out/src/api'
import type { Align, Block, Doc, Entry, Item, Span } from './document'
import { ommlFor } from './omml'
import { columnOf, drawnPicture, pictureWords, TWIPS_PER_PIXEL } from './picture-size'
import type { Picture } from './pictures'
import { legalXml } from './xhtml'

const MONOSPACE = 'Consolas'
const INK = '1A1A1A'
const CODE_INK = '3F3F46'
const CODE_FILL = 'F5F5F5'
const HEAD_FILL = 'EFEFEF'
const LINE = 'BFBFBF'
const STEP = 720
const RUNGS = [0, 1, 2, 3, 4, 5, 6, 7, 8]
const DEEPEST_RUNG = RUNGS.length - 1
const CHECKS = { open: '☐ ', done: '☑ ' }
const HEADINGS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]
const BODY = {
  run: { font: 'Calibri', size: 22 },
  paragraph: { spacing: { after: 160, line: 276, lineRule: LineRuleType.AUTO } },
}
function heading(size: number, before: number) {
  return {
    run: { size, bold: true, color: size >= 24 ? INK : CODE_INK },
    paragraph: { spacing: { before, after: Math.round(before / 2) } },
  }
}
const CODE_BORDER = { style: BorderStyle.SINGLE, size: 2, color: 'E4E4E7', space: 4 }
const STYLES: IStylesOptions = {
  default: {
    document: BODY,
    title: { run: { size: 52, bold: true, color: INK }, paragraph: { spacing: { after: 280 } } },
    heading1: heading(32, 320),
    heading2: heading(28, 280),
    heading3: heading(24, 240),
    heading4: heading(22, 220),
    heading5: heading(22, 200),
    heading6: heading(20, 200),
  },
  paragraphStyles: [
    { id: 'Normal', name: 'Normal', quickFormat: true, ...BODY },
    {
      id: 'CodeBlock',
      name: 'Code Block',
      basedOn: 'Normal',
      next: 'Normal',
      quickFormat: true,
      run: { font: MONOSPACE, size: 18, color: CODE_INK },
      paragraph: {
        shading: { fill: CODE_FILL },
        spacing: { before: 0, after: 0, line: 240, lineRule: LineRuleType.AUTO },
        contextualSpacing: true,
        border: {
          top: CODE_BORDER,
          bottom: CODE_BORDER,
          left: CODE_BORDER,
          right: CODE_BORDER,
        },
      },
    },
    {
      id: 'Quote',
      name: 'Quote',
      basedOn: 'Normal',
      next: 'Normal',
      quickFormat: true,
      run: { italics: true, color: '52525B' },
      paragraph: {
        indent: { left: STEP },
        border: { left: { style: BorderStyle.SINGLE, size: 12, color: LINE, space: 12 } },
        spacing: { after: 120 },
      },
    },
    {
      id: 'Caption',
      name: 'Caption',
      basedOn: 'Normal',
      next: 'Normal',
      quickFormat: true,
      run: { size: 18, italics: true, color: '52525B' },
      paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 60, after: 240 } },
    },
  ],
  characterStyles: [
    {
      id: 'Code',
      name: 'Code',
      run: { font: MONOSPACE, size: 18, color: CODE_INK, shading: { fill: CODE_FILL } },
    },
  ],
}
const numbered = (start: number, at: number): INumberingOptions['config'][number] => ({
  reference: `orden-ordered-${at + 1}`,
  levels: RUNGS.map((level) => ({
    level,
    start,
    format: LevelFormat.DECIMAL,
    text: `%${level + 1}.`,
    alignment: AlignmentType.START,
    style: { paragraph: { indent: { left: STEP * (level + 1), hanging: 360 } } },
  })),
})
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' } as const
interface Writer {
  readonly pictures: ReadonlyMap<string, Picture>
  readonly notes: ReadonlyMap<string, number>
  readonly lists: INumberingOptions['config'][number][]
  readonly column: number
}
interface Nesting {
  readonly level: number
  readonly style: string | null
}
const OUTERMOST: Nesting = { level: 0, style: null }
function pictureOf(span: Span, writer: Writer): ImageRun | null {
  const drawn = drawnPicture(span, writer.pictures, IMAGE_TYPES, writer.column)
  if (drawn === null) return null
  return new ImageRun({
    type: drawn.kind,
    data: drawn.picture.bytes,
    transformation: {
      width: Math.max(1, Math.floor(drawn.twips.width / TWIPS_PER_PIXEL)),
      height: Math.max(1, Math.floor(drawn.twips.height / TWIPS_PER_PIXEL)),
    },
    altText: { name: legalXml(drawn.picture.name), ...(span.text ? { description: span.text } : {}) },
  })
}
const HIGHLIGHTS: Record<number, (typeof HighlightColor)[keyof typeof HighlightColor]> = {
  1: HighlightColor.RED,
  2: HighlightColor.DARK_YELLOW,
  4: HighlightColor.GREEN,
  5: HighlightColor.CYAN,
  6: HighlightColor.MAGENTA,
}
const marksOf = (span: Span): IRunPropertiesOptions => ({
  ...(span.bold ? { bold: true } : {}),
  ...(span.italic ? { italics: true } : {}),
  ...(span.strike ? { strike: true } : {}),
  ...(span.mark ? { highlight: HIGHLIGHTS[span.tone ?? 0] ?? HighlightColor.YELLOW } : {}),
  ...(span.sup ? { superScript: true } : {}),
  ...(span.sub ? { subScript: true } : {}),
  ...(span.code ? { style: 'Code' } : span.href === undefined ? {} : { style: 'Hyperlink' }),
})
function textRuns(span: Span): TextRun[] {
  const marks = marksOf(span)
  return span.text.split('\n').map((line, at) => new TextRun({ text: line, ...marks, ...(at > 0 ? { break: 1 } : {}) }))
}
function mathsRun(tex: string): ParagraphChild {
  const omml = ommlFor(tex)
  return omml === null ? new TextRun({ text: tex, style: 'Code' }) : new Maths({ children: omml })
}
function noteRuns(span: Span, writer: Writer): ParagraphChild[] {
  const label = span.note ?? ''
  const number = writer.notes.get(label)
  if (number !== undefined) return [new FootnoteReferenceRun(number)]
  return [new TextRun({ text: label, superScript: true })]
}
function runsOf(spans: readonly Span[], writer: Writer): ParagraphChild[] {
  return spans.flatMap((span) => {
    if (span.picture !== undefined) {
      const drawn = pictureOf(span, writer) ?? new TextRun({ text: pictureWords(span) })
      return [span.href === undefined ? drawn : new ExternalHyperlink({ children: [drawn], link: span.href })]
    }
    if (span.note !== undefined) return noteRuns(span, writer)
    if (span.maths === true) return [mathsRun(span.text)]
    if (span.href !== undefined) {
      return [new ExternalHyperlink({ children: textRuns(span), link: span.href })]
    }
    return textRuns(span)
  })
}
const wordsOf = (spans: readonly Span[]): string => spans.map((span) => span.text).join('')
function alignmentOf(align: Align) {
  if (align === 'center') return AlignmentType.CENTER
  if (align === 'right') return AlignmentType.RIGHT
  return AlignmentType.LEFT
}
const nested = (nesting: Nesting): IParagraphPropertiesOptions => ({
  ...(nesting.level > 0 ? { indent: { left: STEP * nesting.level } } : {}),
  ...(nesting.style === null ? {} : { style: nesting.style }),
})
const CELL_EDGE = { style: BorderStyle.SINGLE, size: 2, color: LINE }
const CELL_BORDERS = { top: CELL_EDGE, bottom: CELL_EDGE, left: CELL_EDGE, right: CELL_EDGE }
function cellOf(spans: readonly Span[], align: Align, head: boolean, writer: Writer): TableCell {
  const shown = head ? spans.map((span) => ({ ...span, bold: true })) : spans
  return new TableCell({
    borders: CELL_BORDERS,
    ...(head ? { shading: { fill: HEAD_FILL } } : {}),
    children: [new Paragraph({ alignment: alignmentOf(align), children: runsOf(shown, writer) })],
  })
}
function tableOf(block: Extract<Block, { kind: 'table' }>, writer: Writer): Table {
  const row = (cells: readonly Span[][], head: boolean) =>
    new TableRow({
      ...(head ? { tableHeader: true } : {}),
      children: cells.map((cell, at) => cellOf(cell, block.align[at] ?? null, head, writer)),
    })
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [row(block.head, true), ...block.rows.map((cells) => row(cells, false))],
  })
}
function itemChildren(item: Item, reference: string | null, nesting: Nesting, writer: Writer): FileChild[] {
  const check = item.checked === null ? [] : [new TextRun({ text: item.checked ? CHECKS.done : CHECKS.open })]
  const rung = Math.min(nesting.level, DEEPEST_RUNG)
  const own = new Paragraph({
    ...(reference === null ? { bullet: { level: rung } } : { numbering: { reference, level: rung } }),
    children: [...check, ...runsOf(item.spans, writer)],
  })
  return [own, ...childrenOf(item.blocks, writer, { ...nesting, level: nesting.level + 1 })]
}
function paragraphChildren(spans: readonly Span[], writer: Writer, nesting: Nesting): FileChild[] {
  const only = spans.length === 1 ? spans[0] : undefined
  const drawn = only?.picture === undefined ? null : pictureOf(only, writer)
  if (only !== undefined && drawn !== null) {
    const caption = only.text ? [new Paragraph({ style: 'Caption', children: [new TextRun({ text: only.text })] })] : []
    return [new Paragraph({ alignment: AlignmentType.CENTER, children: [drawn] }), ...caption]
  }
  return [new Paragraph({ ...nested(nesting), children: runsOf(spans, writer) })]
}
function entryChildren(entry: Entry, writer: Writer, nesting: Nesting): FileChild[] {
  const term = entry.term.map((span) => ({ ...span, bold: true }))
  return [
    new Paragraph({ ...nested(nesting), children: runsOf(term, writer) }),
    ...entry.details.map(
      (detail) =>
        new Paragraph({
          ...nested(nesting),
          indent: { left: STEP * (nesting.level + 1) },
          children: runsOf(detail, writer),
        }),
    ),
  ]
}
function blockChildren(block: Block, writer: Writer, nesting: Nesting): FileChild[] {
  switch (block.kind) {
    case 'heading': {
      const level = Math.min(Math.max(block.level, 1), HEADINGS.length)
      return [
        new Paragraph({
          heading: HEADINGS[level - 1] ?? HeadingLevel.HEADING_1,
          keepNext: true,
          children: runsOf(block.spans, writer),
        }),
      ]
    }
    case 'paragraph':
      return paragraphChildren(block.spans, writer, nesting)
    case 'code':
      return block.code
        .split('\n')
        .map((line) => new Paragraph({ style: 'CodeBlock', children: [new TextRun({ text: line })] }))
    case 'maths':
      return [new Paragraph({ alignment: AlignmentType.CENTER, children: [mathsRun(block.tex)] })]
    case 'quote': {
      const label =
        block.label === null
          ? []
          : [
              new Paragraph({
                style: 'Quote',
                children: [new TextRun({ text: block.label, bold: true })],
              }),
            ]
      return [...label, ...childrenOf(block.blocks, writer, { ...nesting, style: 'Quote' })]
    }
    case 'list': {
      const list = block.ordered ? numbered(block.start, writer.lists.length) : null
      if (list) writer.lists.push(list)
      return block.items.flatMap((item) => itemChildren(item, list?.reference ?? null, nesting, writer))
    }
    case 'table':
      return [tableOf(block, writer)]
    case 'terms':
      return block.entries.flatMap((entry) => entryChildren(entry, writer, nesting))
    case 'rule':
      return [
        new Paragraph({
          ...nested(nesting),
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 6 } },
        }),
      ]
    case 'break':
      return [new Paragraph({ children: [new PageBreak()] })]
  }
}
const childrenOf = (blocks: readonly Block[], writer: Writer, nesting: Nesting): FileChild[] =>
  blocks.flatMap((block) => blockChildren(block, writer, nesting))
function titleChildren(doc: Doc): FileChild[] {
  const first = doc.blocks[0]
  const heads = first?.kind === 'heading' && wordsOf(first.spans).trim() === doc.title.trim()
  if (heads || !doc.named) return []
  return [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: doc.title })] })]
}
function footnotesOf(doc: Doc, writer: Writer): Record<string, { children: Paragraph[] }> {
  return Object.fromEntries(
    doc.notes.map((note, at) => [
      String(at + 1),
      { children: [new Paragraph({ children: runsOf(note.spans, writer) })] },
    ]),
  )
}
const pageOf = (paper: PaperTwips): ISectionPropertiesOptions => ({
  page: {
    size: {
      width: paper.width,
      height: paper.height,
      orientation: paper.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
    },
    margin: {
      top: paper.margin,
      right: paper.margin,
      bottom: paper.margin,
      left: paper.margin,
    },
  },
})
function runningOf(paper: PaperTwips) {
  const line = (text: string) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text, size: 18, color: CODE_INK })],
    })
  return {
    ...(paper.header ? { headers: { default: new Header({ children: [line(paper.header)] }) } } : {}),
    ...(paper.footer ? { footers: { default: new Footer({ children: [line(paper.footer)] }) } } : {}),
  }
}
function legalStrings<T>(value: T): T {
  if (typeof value === 'string') return legalXml(value) as T
  if (Array.isArray(value)) return value.map(legalStrings) as T
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [key, key === 'picture' ? one : legalStrings(one)]),
  ) as T
}
export async function toDocx(written: Doc, pictures: readonly Picture[], sheet: PaperTwips): Promise<Uint8Array> {
  const doc = legalStrings(written)
  const paper = legalStrings(sheet)
  const writer: Writer = {
    pictures: new Map(pictures.map((picture) => [picture.src, picture])),
    notes: new Map(doc.notes.map((note, at) => [note.label, at + 1])),
    lists: [],
    column: columnOf(paper),
  }
  const children = [...titleChildren(doc), ...childrenOf(doc.blocks, writer, OUTERMOST)]
  const footnotes = footnotesOf(doc, writer)
  const file = new Document({
    title: doc.title,
    ...(doc.author === null ? {} : { creator: doc.author }),
    styles: STYLES,
    numbering: { config: writer.lists },
    footnotes,
    sections: [
      {
        properties: pageOf(paper),
        ...runningOf(paper),
        children,
      },
    ],
  })
  return fromBase64(await Packer.toBase64String(file))
}
