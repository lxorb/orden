import type { Scheme } from '@orden/contracts'
import { AA, hexOf, type Lift, over, type Rgb, rgbOf, scrimFloor, type Span } from '../../../theme/src/api'
import type { Palette } from '../wallpaper/floors'
import { along, type Stops } from './pairs'

export type Sides = Record<Scheme, Palette>
export interface Source {
  colour: Rgb
  page: boolean
}
export interface Frame {
  scheme: Scheme
  tint: string
  second?: string
  wash: number
  edge: string
}
export interface Bar {
  colour: string
  scheme: Scheme
}
export const PAGE_WASH = 0.8
export const MARK_TONE = 0.22
const EDGE = 0.12
const TONES = [MARK_TONE, 0.16, 0.11, 0.06, 0]
const HOVER = 0.1
export const GRAIN = 0.025
const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]
function stacks(side: Palette, grain = 0): Lift[][] {
  const hover = { colour: side.text, alpha: HOVER }
  const own = [[], [hover], [side.layer], [side.layer, hover]]
  if (grain <= 0) return own
  return [WHITE, BLACK].flatMap((speck) => own.map((stack) => [{ colour: speck, alpha: grain }, ...stack]))
}
function other(scheme: Scheme): Scheme {
  return scheme === 'dark' ? 'light' : 'dark'
}
const AIM = AA + 0.1
function floorOf(side: Palette, scrim: Rgb, span: Span, aim = AIM, grain = 0): number {
  return stacks(side, grain)
    .map((lifts) => scrimFloor(side.ink, scrim, span, lifts, aim))
    .reduce((high, one) => Math.max(high, one))
}
const solid = (colour: Rgb): Span => ({ least: colour, most: colour })
export function barFor(page: Rgb, app: Scheme, sides: Sides): Bar {
  const covered = (scheme: Scheme) => floorOf(sides[scheme], sides[scheme].scrim, solid(page))
  const scheme = covered(other(app)) < covered(app) ? other(app) : app
  return { colour: hexOf(over(sides[scheme].scrim, covered(scheme), page)), scheme }
}
function toneOf(colour: Rgb, strength: number, side: Palette): Rgb {
  const tones = TONES.map((amount) => written(over(colour, amount * strength, side.scrim)))
  return tones.find((one) => floorOf(side, one, solid(one)) === 0) ?? side.scrim
}
export function frameFor(source: Source, app: Scheme, sides: Sides, paper: Rgb, strength = 1): Frame {
  const bar = source.page ? barFor(source.colour, app, sides) : null
  const scheme = bar?.scheme ?? app
  const side = sides[scheme]
  const toned = bar
    ? written(over(rgbOf(bar.colour) ?? source.colour, strength, side.scrim))
    : toneOf(source.colour, strength, side)
  const lift = floorOf(side, side.scrim, solid(toned))
  const tint = lift > 0 ? written(over(side.scrim, lift, toned)) : toned
  const wash = Math.max(bar ? PAGE_WASH : 1, floorOf(side, tint, solid(paper)))
  return { scheme, tint: hexOf(tint), wash, edge: edgeOn(tint, side) }
}
function edgeOn(ground: Rgb, side: Palette): string {
  return hexOf(over(side.text, EDGE, ground))
}
function written(colour: Rgb): Rgb {
  return rgbOf(hexOf(colour)) ?? colour
}
export function pairFor(stops: Stops, app: Scheme, sides: Sides, strength = 1): Frame & { second: string } {
  const side = sides[app]
  const toned = (one: Rgb) => written(over(one, strength, side.scrim))
  const pair: Stops = [toned(stops[0]), toned(stops[1])]
  const lift = along(pair)
    .map((one) => floorOf(side, side.scrim, solid(one), AIM, GRAIN))
    .reduce((high, one) => Math.max(high, one))
  const [first, second] = pair.map((one) => (lift > 0 ? written(over(side.scrim, lift, one)) : one)) as [Rgb, Rgb]
  return { scheme: app, tint: hexOf(first), second: hexOf(second), wash: 1, edge: edgeOn(first, side) }
}
