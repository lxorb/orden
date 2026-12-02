import { theme, type ThemeSetting, type ThemeValue } from '../../../theme/src/api'
import { rangeSetting as range } from '../translucent-settings'
import { WALLPAPER_THEME } from './held'
import { type Dials, TINT_INITIAL, tintOf } from './look'
import type { Tone } from './render'

const CONTENT_TINT: Record<string, number> = { opaque: 100, tinted: TINT_INITIAL, clear: 0 }
export function tintCarried(content: ThemeValue | undefined): number {
  return CONTENT_TINT[String(content)] ?? TINT_INITIAL
}

export function wallpaperSettings(): ThemeSetting[] {
  return [
    range('blur', 'Blur', 'How much the picture is blurred.', 0, 60, 28, 'px'),
    {
      ...range('dim', 'Dim', 'How much the picture is darkened.', 0, 90, 10, '%'),
      paint: (value) => ({ '--orden-dim': `${String(value)}%` }),
    },
    range('saturation', 'Saturation', 'How vivid the colours of the picture are.', 0, 200, 100, '%'),
    range(
      'ground',
      'Tint',
      'How much of the theme’s own background lies over the picture under every page: none shows the picture as it is, all of it hides it.',
      0,
      100,
      tintCarried(theme.keptFor(WALLPAPER_THEME, 'content')),
      '%',
    ),
    range('grain', 'Grain', 'Adds a film grain over the picture.', 0, 100, 0, '%'),
    {
      id: 'empty',
      label: 'Empty panes',
      hint: 'An empty pane shows the picture rather than paper.',
      own: true,
      kind: 'switch',
      initial: true,
      paint: () => ({}),
    },
  ]
}
export function dialsOf(values: Record<string, ThemeValue>): Dials {
  return {
    blur: Number(values.blur ?? 28),
    dim: Number(values.dim ?? 10),
    grain: Number(values.grain ?? 0),
    empty: values.empty !== false,
    tint: tintOf(Number(values.ground ?? TINT_INITIAL)),
  }
}
export function toneOf(values: Record<string, ThemeValue>): Tone {
  return { saturation: Number(values.saturation ?? 100) / 100 }
}
