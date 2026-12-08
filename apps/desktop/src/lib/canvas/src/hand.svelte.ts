import { middleButton, penButton } from '../../pen-button/src/api'
import { penKind } from '../../plane/src/api'
import { keep, method, storedText, wordSaid } from '../../platform/src/api'
import { viewport } from '../../ui-kit/src/api'

const SEEN = 'orden:pen-seen'
const DRAWS = 'orden:finger-draws'
const saved = (key: string): boolean => storedText(key) === 'yes'
function remember(key: string, on: boolean) {
  keep(key, on ? 'yes' : 'no')
}
class Hand {
  penSeen = $state(saved(SEEN))
  fingerDraws = $state(saved(DRAWS))
  sawPen() {
    if (this.penSeen) return
    this.penSeen = true
    remember(SEEN, true)
  }
  toggleFinger() {
    this.fingerDraws = !this.fingerDraws
    remember(DRAWS, this.fingerDraws)
  }
}
export const hand = new Hand()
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
