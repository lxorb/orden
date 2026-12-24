import { wallpaperCss } from '@orden/themes/wallpaper'
import { theme } from '../../../theme/src/api'
import { coloursOf, fieldFloors } from './colours'
import type { Scheme } from '@orden/contracts'
import { type Held, heldDark, heldWallpaper } from './held'
import { wallpaperRule } from './look'
import { wallpaperDials } from './settings'

const shown: Record<Scheme, Held | null | undefined> = { light: undefined, dark: undefined }
export function showPicture(scheme: Scheme, held: Held | null | undefined): void {
  shown[scheme] = held
}
export function wallpaperSheet(): string {
  const pictures = {
    light: shown.light === undefined ? heldWallpaper() : shown.light,
    dark: shown.dark === undefined ? heldDark() : shown.dark,
  }
  return `${wallpaperCss}\n${wallpaperRule(pictures, wallpaperDials(), coloursOf(theme.accent), fieldFloors())}`
}
