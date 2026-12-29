import { focusShownPane, keyboardInApp } from '@orden/contracts'
import {
  handedBack,
  handingBack,
  holdsKeys,
  letFieldGo,
  mayBeCommand,
  overlays,
  placesOf,
  takesWords,
  viewport,
} from '../../ui-kit/src/api'
import {
  hearPresses,
  IN_A_PAGE,
  isDesktop,
  keyboardAgain,
  keyboardLayers,
  keyboardLent,
  lendKeyboard,
} from '../../platform/src/api'
import { adrift, pressedThrough } from './adrift'
import { POINTING } from './trap'

const LEAVING = 300
const DRAGGED = new Set(['insertFromDrop', 'deleteByDrag'])
const UNDONE_BY_BROWSER = 'input, textarea, [contenteditable="plaintext-only"]'
const LAYERS = '.orden-screen, .orden-layer, .orden-bubble'
function standing(at: HTMLElement): boolean {
  return at.isConnected && holdsKeys(at)
}
function strayed(event: InputEvent): void {
  const at = event.target
  const keyboard = document.activeElement
  if (!(at instanceof Element) || DRAGGED.has(event.inputType)) return
  if (event.inputType.startsWith('history') && at.matches(UNDONE_BY_BROWSER)) return
  if (adrift(keyboard) || at.contains(keyboard)) return
  event.preventDefault()
  getSelection()?.removeAllRanges()
}
const afterEvent = (then: () => void) => void setTimeout(then)
const count = () => keyboardLayers(overlays.keyed)
const inAPage = () => document.documentElement.hasAttribute(IN_A_PAGE)
class KeyboardHome {
  private here: HTMLElement | null = null
  private last: HTMLElement | null = null
  private places: HTMLElement[] = []
  private lastInLayer = false
  private pressing = false
  private letGo = false
  private regaining = false
  private settling = 0
  private readonly held = new ResizeObserver(() => this.settle())
  constructor() {
    const capture = { capture: true }
    this.focused(document.activeElement)
    addEventListener('focusin', (event) => this.focused(event.target), capture)
    addEventListener('focusout', (event) => event.relatedTarget === null && this.settle(), capture)
    addEventListener('keydown', (event) => this.typed(event), capture)
    addEventListener('beforeinput', (event) => strayed(event), capture)
    addEventListener('focus', (event) => event.target instanceof Node || this.back(), capture)
    addEventListener('pointerdown', (event) => this.aimed(event.target), capture)
    addEventListener('pointerdown', count, capture)
    addEventListener('blur', count)
    addEventListener('pointerup', () => afterEvent(keyboardAgain), capture)
    addEventListener('pointercancel', () => afterEvent(keyboardAgain), capture)
    overlays.beforePress = () => this.pressed()
    overlays.watch((dismissed) => {
      if (dismissed || overlays.keyed > 0) count()
      if (overlays.keyed === 0) this.settle()
    })
    if (isDesktop) {
      keyboardAgain()
      void import('../../windows/src/api')
        .then(({ hearHere }) =>
          Promise.all([
            hearHere('orden://keyboard-lent', lendKeyboard),
            hearPresses((_, later) => {
              if (!later && document.hasFocus()) dispatchEvent(new FocusEvent('blur'))
            }),
          ]),
        )
        .catch(() => undefined)
    }
  }
  private pressed() {
    document.documentElement.setAttribute(POINTING, '')
    this.pressing = true
    this.letGo = true
    afterEvent(() => {
      this.pressing = false
      this.letGo = adrift(document.activeElement)
    })
  }
  private aimed(at: EventTarget | null) {
    if (takesWords(at) && at instanceof Element && !at.closest(LAYERS)) keyboardInApp(true)
  }
  private focused(at: EventTarget | null) {
    if (!(at instanceof HTMLElement) || adrift(at)) return
    this.last = at
    this.places = placesOf(at)
    this.held.disconnect()
    this.held.observe(at)
    this.letGo = false
    this.lastInLayer = overlays.depth > 0 || at.closest(LAYERS) !== null
    if (this.lastInLayer || this.regaining || handingBack()) return
    if (!document.hasFocus() && !keyboardLent()) {
      this.settle()
      return
    }
    if (this.pressing && pressedThrough(at)) return
    this.here = at
    keyboardInApp(true)
  }
  private typed(event: KeyboardEvent) {
    if (!event.isTrusted) return
    if (['Alt', 'Control', 'Shift', 'Meta', 'AltGraph'].includes(event.key)) return
    if (event.key !== 'Escape') document.documentElement.removeAttribute(POINTING)
    if (overlays.depth > 0) return
    if (inAPage() && !this.letGo && adrift(document.activeElement)) {
      if (!mayBeCommand(event)) this.orHome()
      return
    }
    if (this.taken()) this.orHome()
    if (!adrift(document.activeElement)) keyboardInApp(true)
  }
  private back() {
    this.regaining = true
    setTimeout(() => (this.regaining = false))
    requestAnimationFrame(() => {
      if (document.hasFocus() && !inAPage()) this.orHome()
    })
  }
  private settle() {
    cancelAnimationFrame(this.settling)
    const until = performance.now() + LEAVING
    const look = (first: boolean) => {
      this.settling = requestAnimationFrame(() => {
        count()
        if (overlays.depth > 0) return
        const at = document.activeElement
        const leaving = !adrift(at) && at === this.last && this.lastInLayer
        if (first || (leaving && performance.now() < until)) {
          look(false)
          return
        }
        if (inAPage()) {
          this.here = null
          if (!keyboardLent()) letFieldGo()
        } else if (this.lost() && (this.lastInLayer || this.taken())) this.orHome()
        else if (adrift(at)) keyboardInApp(false)
      })
    }
    look(true)
  }
  private lost(): boolean {
    const at = document.activeElement
    return adrift(at) || (at === this.last && this.taken())
  }
  private taken(): boolean {
    if (this.last === null || this.letGo || inAPage()) return false
    return !standing(this.last)
  }
  private orHome() {
    if (overlays.depth === 0 && this.lost()) this.home()
  }
  private home() {
    if (this.taken() && !this.lastInLayer && handedBack(this.places)) this.here = this.last
    if (!inAPage() && this.here && standing(this.here)) this.here.focus({ preventScroll: true })
    else if (viewport.touch || !focusShownPane()) return
    document.activeElement?.dispatchEvent(new Event('orden-keyboard-home'))
  }
}
new KeyboardHome()
