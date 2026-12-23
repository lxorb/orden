import { middleButton, penButton } from '../../pen-button/src/api'
import { penKind } from '../../plane/src/api'
import { KeptSwitch, method, wordSaid } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'

const seen = new KeptSwitch('orden:pen-seen', 'yes', 'no')
const draws = new KeptSwitch('orden:finger-draws', 'yes', 'no')
export const hand = {
  get penSeen(): boolean {
    return seen.on
  },
  get fingerDraws(): boolean {
    return draws.on
  },
  sawPen() {
    if (!seen.on) seen.set(true)
  },
  toggleFinger() {
    draws.set(!draws.on)
  },
}
let word = ''
void wordSaid().then((said) => (word = said))
let side: { id: number; erases: boolean } | null = null
function sideErases(id: number): boolean {
  if (side?.id !== id) side = { id, erases: method('penSide')?.(word) ?? false }
  return side.erases
}
export function kindOf(event: PointerEvent) {
  const button = penButton.does
  if (event.type === 'pointerdown') side = null
  const seen = penKind(event, {
    penSeen: hand.penSeen,
    touch: viewport.touch,
    button: button === 'none' ? null : button,
    sideErases: () => sideErases(event.pointerId),
  })
  return event.type === 'pointerdown' && event.button === 1 ? { ...seen, asks: middleButton.does } : seen
}
