import { chorded, type Keystroke } from './keys'
import { viewport } from './viewport.svelte'

export const enterSends = (event: Keystroke): boolean =>
  event.key === 'Enter' && !event.shiftKey && (chorded(event) || !viewport.softKeys)
