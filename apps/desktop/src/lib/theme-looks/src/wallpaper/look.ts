import { AA, hexOf, over, type Rgb, rgbOf, SHARP, type Span } from '../../../theme/src/api'
import { percent } from '../../../ui-controls/src/api'
import { floorFor, type Palette } from './floors'
import type { Scheme } from '@orden/contracts'
import type { Held } from './held'

export const TINT_INITIAL = 50
export interface Dials {
  blur: number
  dim: number
  grain: number
  empty: boolean
  tint: number
}
export interface Colours {
  palette: Palette
  field: Span
}
const GRAIN_MOST = 0.16
const SOFT = 16
export function aimFor(blur: number): number {
  return AA + (SHARP - AA) * Math.max(0, 1 - blur / SOFT)
}
export function grained(span: Span, grain: number): Span {
  const alpha = (Math.min(100, Math.max(0, grain)) / 100) * GRAIN_MOST
  if (alpha <= 0) return span
  return {
    least: over([0, 0, 0], alpha, span.least),
    most: over([255, 255, 255], alpha, span.most),
  }
}
const ANY: Span = { least: [0, 0, 0], most: [255, 255, 255] }
export interface Floors {
  chrome: number
  ground: string
}
export function floorsOf(
  held: Held | null,
  scheme: Scheme,
  dials: Pick<Dials, 'blur' | 'grain'> & Partial<Pick<Dials, 'tint'>>,
  colours: Colours,
  fieldFloor: number,
): Floors {
  const { palette } = colours
  const known = held?.span
  const span = grained(known ?? (held ? ANY : colours.field), dials.grain)
  const aim = held ? aimFor(dials.blur) : AA
  const legible = held
    ? known
      ? floorFor(palette, span, aim)
      : (held[scheme]?.floor ?? floorFor(palette, span, aim))
    : Math.max(fieldFloor, floorFor(palette, span, aim))
  const chrome = dials.tint !== undefined && tintOf(dials.tint) === 0 ? 0 : legible
  const mean = rgbOf(held?.mean ?? '') ?? middle(span)
  return { chrome, ground: hexOf(over(palette.scrim, chrome, mean)) }
}
function middle(span: Span): Rgb {
  return [0, 1, 2].map((at) => ((span.least[at] ?? 0) + (span.most[at] ?? 0)) / 2) as unknown as Rgb
}
export function placement(held: Held | null): string {
  const [x, y] = held?.focus ?? [0.5, 0.5]
  return `${percentOf(x)} ${percentOf(y)}`
}
function percentOf(fraction: number): string {
  return `${Math.round(fraction * 1000) / 10}%`
}
export function grainOf(grain: number): string {
  const alpha = (Math.min(100, Math.max(0, grain)) / 100) * GRAIN_MOST
  if (alpha <= 0) return 'none'
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='192' height='192'>" +
    "<filter id='n' color-interpolation-filters='sRGB'>" +
    "<feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/>" +
    "<feColorMatrix type='saturate' values='0'/>" +
    '<feComponentTransfer>' +
    "<feFuncR type='linear' slope='2.2' intercept='-.6'/>" +
    "<feFuncG type='linear' slope='2.2' intercept='-.6'/>" +
    "<feFuncB type='linear' slope='2.2' intercept='-.6'/>" +
    `<feFuncA type='linear' slope='0' intercept='${alpha.toFixed(3)}'/>` +
    '</feComponentTransfer></filter>' +
    "<rect width='100%' height='100%' filter='url(%23n)'/></svg>"
  return `url("data:image/svg+xml,${svg.replaceAll('<', '%3C').replaceAll('>', '%3E')}")`
}
function pictureLines(held: Held | null): string[] {
  return [
    ...(held ? [`--wallpaper-picture: url("${held.picture}");`] : []),
    ...(held?.mean ? [`--wallpaper-mean: ${held.mean};`] : []),
    `--wallpaper-position: ${placement(held)};`,
  ]
}
export function picturesRule(pictures: { light: Held | null; dark: Held | null }): string {
  const floors = (['dark', 'light'] as const).flatMap((scheme) => {
    const held = scheme === 'dark' ? (pictures.dark ?? pictures.light) : pictures.light
    const side = held?.[scheme]
    return side
      ? [`--wallpaper-floor-${scheme}: ${percent(side.floor)};`, `--wallpaper-ground-${scheme}: ${side.ground};`]
      : []
  })
  return block(':root', [...pictureLines(pictures.light), ...floors])
}
export function tintOf(said: number): number {
  return Number.isFinite(said) ? Math.min(100, Math.max(0, Math.round(said))) : TINT_INITIAL
}
function block(selector: string, lines: string[]): string {
  return `${selector} {\n${lines.map((line) => `  ${line}\n`).join('')}}\n`
}
export function wallpaperRule(
  pictures: { light: Held | null; dark: Held | null },
  dials: Dials,
  colours: Record<Scheme, Colours>,
  fieldFloors: Record<Scheme, number>,
): string {
  const root: string[] = [
    ...pictureLines(pictures.light),
    `--wallpaper-grain: ${grainOf(dials.grain)};`,
    `--orden-dim: ${dials.dim}%;`,
    `--wallpaper-tint: ${tintOf(dials.tint)}%;`,
    `--empty-ground: ${dials.empty ? 'transparent' : 'var(--content-ground)'};`,
  ]
  for (const scheme of ['dark', 'light'] as const) {
    const held = scheme === 'dark' ? (pictures.dark ?? pictures.light) : pictures.light
    const floors = floorsOf(held, scheme, dials, colours[scheme], fieldFloors[scheme])
    root.push(
      `--wallpaper-floor-${scheme}: ${percent(floors.chrome)};`,
      `--wallpaper-ground-${scheme}: ${floors.ground};`,
    )
  }
  const dark = pictures.dark ? block(":root[data-theme='dark']", pictureLines(pictures.dark)) : ''
  return `${block(':root', root)}${dark}`
}
