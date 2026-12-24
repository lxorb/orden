import type { Scheme } from '@orden/contracts'
import { AA, type Lift, over, type Rgb, rgbOf, scrimFloor, type Span } from '../../../theme/src/api'

export interface Palette {
  ink: Rgb
  scrim: Rgb
  layer: Lift
  text: Rgb
}
const INK = 0.08
const SCRIM = 0.4
function stacks(palette: Palette): Lift[][] {
  const hover = {
    colour: over(palette.text, INK / (INK + SCRIM), palette.scrim),
    alpha: INK + SCRIM,
  }
  return [[], [hover], [palette.layer], [palette.layer, hover]]
}
export function tokenOf(css: string, scheme: Scheme, name: string): string {
  const from = css.search(new RegExp(String.raw`\[data-theme='${scheme}'\]\s*\{`))
  const block = css.slice(from, css.indexOf('}', from))
  const said = new RegExp(String.raw`${name}\s*:\s*([^;]+);`).exec(block)?.[1]
  if (from < 0 || !said) throw new Error(`the sheet states no ${name} for the ${scheme} side`)
  return said.trim()
}
export function colourOf(css: string, scheme: Scheme, name: string): Rgb {
  const colour = rgbOf(tokenOf(css, scheme, name))
  if (!colour) throw new Error(`${name} is not a colour`)
  return colour
}
const WALLPAPER = { scrim: '--wallpaper-scrim', layer: '--wallpaper-layer' }
export function paletteOf(css: string, scheme: Scheme, names = WALLPAPER): Palette {
  const alpha = Number(/\/\s*([\d.]+)\s*\)$/.exec(tokenOf(css, scheme, names.layer))?.[1] ?? 1)
  return {
    ink: colourOf(css, scheme, '--muted'),
    text: colourOf(css, scheme, '--text'),
    scrim: colourOf(css, scheme, names.scrim),
    layer: { colour: colourOf(css, scheme, names.layer), alpha },
  }
}
export function floorFor(palette: Palette, span: Span, aim = AA): number {
  return stacks(palette)
    .map((lifts) => scrimFloor(palette.ink, palette.scrim, span, lifts, aim))
    .reduce((high, one) => Math.max(high, one))
}
