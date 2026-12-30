import type { PDFPageProxy } from 'pdfjs-dist'
import type { Transform } from './highlights'

type TextContent = Awaited<ReturnType<PDFPageProxy['getTextContent']>>
type TextItem = Extract<TextContent['items'][number], { str: string }>
const FINE = 4
const MEASURED = 100
const SAME = 0.5
const STRAIGHT = 0.001
interface Run {
  span: HTMLElement
  font: string
  x: number
  wide: number
  natural: number
}
interface Line {
  angle: number
  y: number
  tall: number
  end: number
  box: HTMLElement
  runs: Run[]
}
export const byWord = (items: TextContent['items']): TextContent['items'] =>
  items.flatMap((item): TextContent['items'] => {
    if (!('str' in item)) return [item]
    const { words = [] } = item as { words?: number[] }
    const parts = item.str.split(/( )/)
    if (words.length !== parts.length + 1) return [item]
    const [a, b, c, d, x, y] = item.transform as unknown as Transform
    const along = Math.hypot(a, b) || 1
    return parts.map((part, at) => {
      const from = words[at] ?? 0
      const to = words[at + 1] ?? from
      const moved = [a, b, c, d, x + (a / along) * from, y + (b / along) * from]
      const ends = item.hasEOL && at === parts.length - 1
      return { ...item, str: part, width: to - from, transform: moved, hasEOL: ends }
    })
  })
const LETTER = /\P{M}/gu
export function layLines(content: TextContent, view: Transform, scale: number, into: HTMLElement): HTMLElement[] {
  const [va, vb, vc, vd, ve, vf] = view.map((one) => one * FINE) as unknown as Transform
  const ruler = document.createElement('canvas').getContext('2d')
  const spans: HTMLElement[] = []
  const lines: Line[] = []
  const laid = document.createDocumentFragment()
  let line: Line | null = null
  const put = (item: TextItem, span: HTMLElement) => {
    const [a, b, c, d, e, f] = item.transform as unknown as Transform
    const style = content.styles[item.fontName]
    const family = style?.fontFamily ?? 'sans-serif'
    if (ruler) ruler.font = `${MEASURED}px ${family}`
    const measured = ruler?.measureText(item.str)
    const above = measured?.fontBoundingBoxAscent ?? 0.8
    const below = measured?.fontBoundingBoxDescent ?? 0.2
    const left = va * e + vc * f + ve
    const top = vb * e + vd * f + vf
    const tall = Math.hypot(va * c + vc * d, vb * c + vd * d)
    const along = Math.atan2(vb * a + vd * b, va * a + vc * b) + (style?.vertical ? Math.PI / 2 : 0)
    const angle = Math.abs(along) < STRAIGHT ? 0 : along
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const x = left * cos + top * sin
    const y = top * cos - left * sin
    const follows = line && Math.abs(line.angle - angle) < STRAIGHT && Math.abs(line.y - y) <= SAME
    if (!line || !follows || Math.abs(line.tall - tall) > SAME || Math.abs(line.end - x) > tall) {
      const up = (tall * above) / (above + below)
      const box = document.createElement('div')
      box.style.left = `${(left + up * sin).toFixed(2)}px`
      box.style.top = `${(top - up * cos).toFixed(2)}px`
      box.style.lineHeight = `${tall.toFixed(2)}px`
      if (angle) box.style.rotate = `${angle.toFixed(4)}rad`
      line = { angle, y, tall, box, runs: [], end: x }
      lines.push(line)
      laid.append(box)
    }
    span.textContent = item.str
    span.dir = item.dir
    span.style.fontFamily = family
    line.box.append(span)
    const wide = (style?.vertical ? item.height : item.width) * scale * FINE
    line.runs.push({ span, font: item.fontName, x, wide, natural: (measured?.width ?? 0) / MEASURED })
    if (item.str.trim()) line.end = x + wide
  }
  for (const item of content.items) {
    if (!('str' in item)) continue
    const span = document.createElement('span')
    spans.push(span)
    if (item.str) put(item, span)
    if (!item.hasEOL) continue
    laid.append(document.createElement('br'))
    line = null
  }
  for (const { runs, tall } of lines) {
    const fonts = new Map<string, { wide: number; natural: number }>()
    for (const { span, font, wide, natural } of runs) {
      if (!natural || span.textContent.trim().length < 2) continue
      const sum = fonts.get(font)
      fonts.set(font, { wide: wide + (sum?.wide ?? 0), natural: natural + (sum?.natural ?? 0) })
    }
    let end = runs[0]?.x ?? 0
    for (const { span, font, x, wide, natural } of runs) {
      const fit = fonts.get(font)
      const size = fit ? fit.wide / fit.natural : tall
      span.style.fontSize = `${size.toFixed(2)}px`
      if (Math.abs(x - end) > SAME) {
        span.style.marginLeft = `${(x - end).toFixed(2)}px`
        end = x
      }
      const letters = span.dir === 'ltr' ? (span.textContent.match(LETTER)?.length ?? 0) : 0
      if (letters) span.style.letterSpacing = `${((wide - natural * size) / letters).toFixed(3)}px`
      end += letters ? wide : natural * size
    }
  }
  into.style.width = into.style.height = `${FINE * 100}%`
  into.style.transform = `scale(${1 / FINE})`
  into.replaceChildren(laid)
  return spans
}
