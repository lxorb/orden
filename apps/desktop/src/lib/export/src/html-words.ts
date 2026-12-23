import type { Span } from './document'

const NOT_SHOWN =
  'script, style, template, title, noscript, textarea, select, svg, canvas, object, video, audio, iframe, embed, dialog:not([open]), [hidden]'
const BLOCKS = new Set(
  'address article aside blockquote center dd details dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main menu nav ol p pre section summary table tbody tfoot thead tr ul'.split(
    ' ',
  ),
)
const ZOOM = /(?:^|;)\s*zoom\s*:\s*(\d+(?:\.\d+)?)%/i
export function parsed(html: string): DocumentFragment {
  const holder = document.createElement('template')
  holder.innerHTML = html
  return holder.content
}
export const unseen = (element: Element): boolean =>
  element.matches(NOT_SHOWN) || (element instanceof HTMLElement && element.style.display === 'none')
function pixelsOf(image: Element, name: string): number | undefined {
  const [, digits] = /^\s*(\d+)\s*(?:px)?\s*$/i.exec(image.getAttribute(name) ?? '') ?? []
  return Number(digits) || undefined
}
export function pictureOf(image: Element): Span[] {
  const picture = image.getAttribute('src')
  if (!picture) return []
  const width = pixelsOf(image, 'width')
  const height = pixelsOf(image, 'height')
  const zoom = Number(ZOOM.exec(image.getAttribute('style') ?? '')?.[1]) || undefined
  return [
    {
      text: image.getAttribute('alt') ?? '',
      picture,
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
      ...(zoom && !width && !height ? { zoom } : {}),
    },
  ]
}
const linesOf = (text: string): Span[] =>
  text
    .split(/(\n)/)
    .filter((part) => part !== '')
    .map((part) => ({ text: part }))
export function paragraphsOf(html: string): Span[][] {
  const out: Span[][] = []
  let spans: Span[] = []
  let line = ''
  const words = (last: boolean) => {
    const tidy = line.replace(/[ \t]*\n[ \t]*/g, '\n')
    const from = spans.length ? tidy : tidy.trimStart()
    spans.push(...linesOf(last ? from.trimEnd() : from))
    line = ''
  }
  const end = () => {
    words(true)
    if (spans.length) out.push(spans)
    spans = []
  }
  const read = (node: Node, kept: boolean) => {
    for (const child of node.childNodes) {
      if (child instanceof Text) line += kept ? child.data : child.data.replace(/[ \t\n\r\f]+/g, ' ')
      if (!(child instanceof Element) || unseen(child)) continue
      const name = child.localName
      if (name === 'br') line += '\n'
      else if (name === 'img') {
        words(false)
        spans.push(...pictureOf(child))
      } else {
        if (BLOCKS.has(name)) end()
        else if (/^t[dh]$/.test(name) && line.trim()) line += ' '
        read(child, kept || name === 'pre')
        if (BLOCKS.has(name)) end()
      }
    }
  }
  read(parsed(html), false)
  end()
  return out
}
