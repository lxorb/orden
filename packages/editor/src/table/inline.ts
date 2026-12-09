import type { SyntaxNode } from '@lezer/common'
import { loadMaths, mathsEngine } from '@orden/markdown/engines'
import { drawMaths } from '../live-preview/render'
import { ordenMarkdownParser } from '../markdown/extensions'
import { mathsOf } from '../markdown/maths'
import { bareHref, linkDestination } from '../links'
import { linkAddress } from '../nodes'
import type { CellPicture, CellPictures } from './pictures'

const TAGS: Record<string, string> = {
  StrongEmphasis: 'strong',
  Emphasis: 'em',
  InlineCode: 'code',
  Strikethrough: 'del',
  Highlight: 'mark',
  Superscript: 'sup',
  Subscript: 'sub',
}
const HIDDEN = new Set([
  'EmphasisMark',
  'CodeMark',
  'StrikethroughMark',
  'HighlightMark',
  'SubscriptMark',
  'SuperscriptMark',
  'LinkMark',
  'LinkTitle',
  'WikilinkMark',
])
const SAFE_URL = /^(https?:\/\/|mailto:|#|\/|\.)/i
interface Maths {
  tex: string
  display: boolean
  from: number
  written: string
}
export type Inline =
  { text: string } | { tag: string; href?: string; children: Inline[]; maths?: Maths; picture?: CellPicture }
function address(shown: Inline, holder: SyntaxNode): Inline {
  const written = 'text' in shown ? shown.text : ''
  if ((holder.name === 'Link' || holder.name === 'Image') && linkAddress(holder)) {
    return shown
  }
  const linked = bareHref(written)
  const href = /^www\./i.test(linked) ? `https://${linked}` : linked
  return SAFE_URL.test(href) ? { tag: 'a', href, children: [shown] } : shown
}
interface Written {
  text: string
  at: number
}
function walked(source: string, pictures?: CellPictures, texts?: Written[]): Inline[] {
  if (!source) return []
  const top = ordenMarkdownParser.parse(source).topNode
  const paragraph = top.firstChild ?? top
  if (paragraph.name === 'BlockMath' && !source.slice(paragraph.to).trim()) return [mathsAt(paragraph, source)]
  const picture = pictures?.at(paragraph, source)
  if (picture) return [{ tag: 'img', children: [], picture }]
  return walk(paragraph, source, paragraph.from, paragraph.to, false, texts, pictures)
}
export function parseInline(source: string): Inline[] {
  return walked(source)
}
function sourceOffset(source: string, shown: number, pictures?: CellPictures): number {
  const texts: Written[] = []
  walked(source, pictures, texts)
  const drawn = texts.reduce((sum, one) => sum + one.text.length, 0)
  if (shown <= 0) return 0
  if (shown >= drawn) return source.length
  let passed = 0
  for (const one of texts) {
    if (shown <= passed + one.text.length) return one.at + (shown - passed)
    passed += one.text.length
  }
  return source.length
}
export function renderInline(source: string, pictures?: CellPictures): DocumentFragment {
  const fragment = document.createDocumentFragment()
  build(fragment, walked(source, pictures), pictures)
  return fragment
}
function mathsAt(node: SyntaxNode, source: string): Inline {
  const { tex, display } = mathsOf((from, to) => source.slice(from, to), node)
  const written = source.slice(node.from, node.to)
  return { tag: 'maths', children: [], maths: { tex: tex.replace(/\\\|/g, '|'), display, from: node.from, written } }
}
function walk(
  node: SyntaxNode,
  source: string,
  from: number,
  to: number,
  bracketed = false,
  texts?: Written[],
  pictures?: CellPictures,
): Inline[] {
  const out: Inline[] = []
  let at = from
  const words = (text: string, start: number): Inline => {
    texts?.push({ text, at: start })
    return { text }
  }
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.from >= to) break
    if (child.to <= at) continue
    if (child.from > at) out.push(words(source.slice(at, child.from), at))
    const picture = pictures?.at(child, source)
    if (picture) {
      out.push({ tag: 'img', children: [], picture })
    } else if (child.name === 'InlineMath') {
      out.push(mathsAt(child, source))
    } else if (child.name === 'Escape') {
      out.push(words(source.slice(child.from + 1, child.to), child.from + 1))
    } else if (child.name === 'InlineCode') {
      const code = codeText(child, source)
      out.push({ tag: 'code', children: [words(code.text, code.from)] })
    } else if (child.name === 'URL') {
      if (linkAddress(node)?.from !== child.from)
        out.push(address(words(source.slice(child.from, child.to), child.from), node))
    } else if (child.name === 'HTMLTag' && /^<br\s*\/?>$/i.test(source.slice(child.from, child.to))) {
      out.push({ tag: 'br', children: [] })
    } else if (bracketed && child.name === 'LinkMark') {
      out.push(words(source.slice(child.from, child.to), child.from))
    } else if (child.name === 'Link' && !linkAddress(child)) {
      out.push(...walk(child, source, child.from, child.to, true, texts, pictures))
    } else if (!HIDDEN.has(child.name)) {
      const children = walk(child, source, child.from, child.to, false, texts, pictures)
      const tag = TAGS[child.name]
      if (child.name === 'Link') {
        const url = linkAddress(child)
        const href = url ? linkDestination(source.slice(url.from, url.to)) : ''
        out.push(SAFE_URL.test(href) ? { tag: 'a', href, children } : { tag: 'a', children })
      } else if (tag) {
        out.push({ tag, children })
      } else {
        out.push(...children)
      }
    }
    at = child.to
  }
  if (at < to) out.push(words(source.slice(at, to), at))
  return out
}
function codeText(node: SyntaxNode, source: string): { text: string; from: number } {
  let from = node.from
  let to = node.to
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name !== 'CodeMark') continue
    if (child.from === from) from = child.to
    if (child.to === to) to = child.from
  }
  return { text: source.slice(from, to).replace(/\\\|/g, '|'), from }
}
function drawn(host: HTMLElement, maths: Maths) {
  const engine = mathsEngine()
  if (engine) {
    drawMaths(engine, maths.tex, maths.display, host)
    return
  }
  host.textContent = maths.written
  void loadMaths().then(() => {
    const ready = mathsEngine()
    if (ready && host.isConnected) drawMaths(ready, maths.tex, maths.display, host)
  })
}
const DRAWN_FROM = 'data-from'
export function shownInSource(
  cell: HTMLElement,
  source: string,
  shown: number,
  before: (node: Node) => number,
  pictures?: CellPictures,
): number {
  if (shown >= cell.textContent.length) return source.length
  let skipped = 0
  for (const host of cell.querySelectorAll<HTMLElement>(`[${DRAWN_FROM}]`)) {
    const start = before(host)
    const length = host.textContent.length
    if (shown > start && shown < start + length) return Number(host.getAttribute(DRAWN_FROM))
    if (start + length <= shown) skipped += length
  }
  return sourceOffset(source, shown - skipped, pictures)
}
function build(parent: Node, nodes: Inline[], pictures?: CellPictures) {
  for (const node of nodes) {
    if ('text' in node) {
      parent.appendChild(document.createTextNode(node.text))
      continue
    }
    if (node.picture && pictures) {
      const host = pictures.draw(node.picture)
      host.setAttribute(DRAWN_FROM, String(node.picture.from))
      parent.appendChild(host)
      continue
    }
    if (node.maths) {
      const host = document.createElement('span')
      host.className = node.maths.display ? 'orden-math-block' : 'orden-math-inline'
      host.setAttribute(DRAWN_FROM, String(node.maths.from))
      drawn(host, node.maths)
      parent.appendChild(host)
      continue
    }
    const element = document.createElement(node.tag)
    if (node.href) element.setAttribute('href', node.href)
    build(element, node.children, pictures)
    parent.appendChild(element)
  }
}
