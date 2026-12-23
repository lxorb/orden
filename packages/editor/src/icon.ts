import { ICON_ATTRIBUTES, type IconParts } from '@orden/markdown/icons'

const SVG_NS = 'http://www.w3.org/2000/svg'
export function svgOf(attributes: Record<string, string>, parts: IconParts): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value)
  for (const [tag, its] of parts) {
    const child = document.createElementNS(SVG_NS, tag)
    for (const [name, value] of Object.entries(its)) if (value !== undefined) child.setAttribute(name, String(value))
    svg.append(child)
  }
  return svg
}
export const iconElement = (parts: IconParts, className?: string): SVGElement =>
  svgOf(className ? { ...ICON_ATTRIBUTES, class: className } : ICON_ATTRIBUTES, parts)
export const glyph = (paths: readonly string[], viewBox = '0 0 14 14'): SVGElement =>
  svgOf(
    { viewBox },
    paths.map((d) => ['path', { d }]),
  )
export const gripDots = (): SVGElement => glyph(['M3 3h.01M3 7h.01M3 11h.01M7 3h.01M7 7h.01M7 11h.01'], '0 0 10 14')
