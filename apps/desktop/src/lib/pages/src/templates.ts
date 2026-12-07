import Grid3x3 from 'lucide/dist/esm/icons/grid-3x3.mjs'
import Grip from 'lucide/dist/esm/icons/grip.mjs'
import Square from 'lucide/dist/esm/icons/square.mjs'
import TextAlignJustify from 'lucide/dist/esm/icons/text-align-justify.mjs'
import type { IconNode } from 'lucide'
import type { Pattern, Spacing } from '@orden/markdown/canvas'

export const PATTERN_WORDS: Record<Pattern, string> = {
  blank: 'Blank',
  lines: 'Lines',
  grid: 'Grid',
  dots: 'Dots',
}
export const PATTERN_ICONS: Record<Pattern, IconNode> = {
  blank: Square,
  lines: TextAlignJustify,
  grid: Grid3x3,
  dots: Grip,
}
export const SPACING_WORDS: Record<Spacing, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
}
