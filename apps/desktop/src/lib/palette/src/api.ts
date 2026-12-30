import { commandRowsLoaded, registered } from '@orden/contracts'
import { latched } from '../../ui-kit/src/api'
import { paletteWords } from '../../workspace/src/api'

export const loadPalette = () => import('./Palette.svelte')
export const paletteDoor = latched(() =>
  Promise.all([loadPalette(), registered(), commandRowsLoaded()]).then(([one]) => one),
)
export function askPalette(mode?: 'commands') {
  const words = paletteWords.words ?? ''
  paletteWords.words = mode === 'commands' && !words.startsWith('>') ? `>${words}` : words
}
