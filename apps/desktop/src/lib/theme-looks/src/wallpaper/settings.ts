import { theme, type ThemeSetting, type ThemeValue } from '../../../theme/src/api'
import { rangeSetting as range, switchSetting, valuesOf } from '../translucent-settings'
import { WALLPAPER_THEME } from './held'
import { type Dials, TINT_INITIAL } from './look'

const CONTENT_TINT: Record<string, number> = { opaque: 100, tinted: TINT_INITIAL, clear: 0 }
export function tintCarried(content: ThemeValue | undefined): number {
  return CONTENT_TINT[String(content)] ?? TINT_INITIAL
}

export function wallpaperSettings(): ThemeSetting[] {
  return [
    range('blur', 'Blur', 'How much the picture is blurred.', 60, 28, 'px'),
    {
      ...range('dim', 'Dim', 'How much the picture is darkened.', 90, 10),
      paint: (value) => ({ '--orden-dim': `${String(value)}%` }),
    },
    range('saturation', 'Saturation', 'How vivid the colours of the picture are.', 200, 100),
    range(
      'ground',
      'Tint',
      'How much of the theme’s own background lies over the picture under every page: none shows the picture as it is, all of it hides it.',
      100,
      tintCarried(theme.keptFor(WALLPAPER_THEME, 'content')),
    ),
    range('grain', 'Grain', 'Adds a film grain over the picture.', 100, 0),
    switchSetting('empty', 'Empty panes', 'An empty pane shows the picture rather than paper.'),
  ]
}
export function wallpaperDials(): Dials {
  const { blur, dim, grain, empty, ground, saturation } = valuesOf(WALLPAPER_THEME, wallpaperSettings())
  return {
    blur: Number(blur),
    dim: Number(dim),
    grain: Number(grain),
    empty: empty === true,
    tint: Number(ground),
    saturation: Number(saturation) / 100,
  }
}
