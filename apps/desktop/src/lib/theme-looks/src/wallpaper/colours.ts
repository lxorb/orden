import { wallpaperCss } from '@orden/themes/wallpaper'
import { accentColour, over, type Rgb, rgbOf, type Span } from '../../../theme/src/api'
import { schemeTokens } from '../scheme-tokens'
import { colourOf, paletteOf } from './floors'
import type { Scheme } from '@orden/contracts'
import type { Colours } from './look'

export function fieldFloors(): Record<Scheme, number> {
  const said = (scheme: Scheme) =>
    Number(new RegExp(String.raw`--wallpaper-floor-${scheme},\s*(\d+)%`).exec(wallpaperCss)?.[1] ?? 60) / 100
  return { dark: said('dark'), light: said('light') }
}
function fieldOf(base: [Rgb, Rgb], accent: Rgb, blue: Rgb): Span {
  const all = base.flatMap((one) => [one, over(accent, 0.4, one), over(blue, 0.25, one)])
  const pick = (choose: (...values: number[]) => number) =>
    [0, 1, 2].map((at) => choose(...all.map((one) => one[at] ?? 0))) as unknown as Rgb
  return { least: pick(Math.min), most: pick(Math.max) }
}
export function coloursOf(accent: string): Record<Scheme, Colours> {
  const side = (scheme: Scheme): Colours => {
    const palette = paletteOf(wallpaperCss, scheme)
    const tone = rgbOf(accentColour(accent, scheme)) ?? palette.text
    const base: [Rgb, Rgb] = [
      colourOf(wallpaperCss, scheme, '--wallpaper-base-1'),
      colourOf(wallpaperCss, scheme, '--wallpaper-base-2'),
    ]
    return { palette, field: fieldOf(base, tone, schemeTokens(scheme, ['--canvas-5'])['--canvas-5'] ?? tone) }
  }
  return { dark: side('dark'), light: side('light') }
}
