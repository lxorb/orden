import { focusShownPane } from '@orden/contracts'
import { frontMayTake, handedBack, holdsKeys, mayBeCommand, overlays, viewport } from '../../ui-kit/src/api'
import {
  IN_A_PAGE,
  invoke,
  isDesktop,
  keyboardAway,
  keyboardBack,
  keyboardHere,
  keyboardLayers,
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
const inAPage = () => document.documentElement.hasAttribute(IN_A_PAGE)
class KeyboardHome {
  private here: HTMLElement | null = null
  private last: HTMLElement | null = null
  private lastInLayer = false
  private astray = false
  private pressing = false
  private letGo = false
  private regaining = false
  private settling = 0
  private readonly held = new ResizeObserver(() => this.settle())
  private playing = false
  private moves = 0
  private played = -1
  constructor() {
    const capture = { capture: true }
    this.focused(document.activeElement)
    addEventListener('focusin', (event) => this.focused(event.target), capture)
    addEventListener('focusout', (event) => event.relatedTarget === null && this.settle(), capture)
    addEventListener('keydown', (event) => this.typed(event), capture)
    addEventListener('beforeinput', (event) => strayed(event), capture)
    addEventListener('blur', (event) => this.window(event, false), capture)
    addEventListener('focus', (event) => this.window(event, true), capture)
    overlays.beforePress = () => this.pressed()
    overlays.watch(() => {
      void keyboardLayers(overlays.keyed)
      if (overlays.depth === 0) this.settle()
    })
    if (isDesktop) {
      void invoke('keyboard_watch').catch(() => undefined)
      void import('../../windows/src/api')
        .then(({ hearHere }) => hearHere('orden://keyboard-in-page', () => void this.went()))
        .catch(() => undefined)
    }
  }
  private pressed() {
    document.documentElement.setAttribute(POINTING, '')
    this.moves += 1
    this.astray = false
    this.pressing = true
    this.letGo = true
    setTimeout(() => {
      this.pressing = false
      this.letGo = adrift(document.activeElement)
    })
  }
  private focused(at: EventTarget | null) {
    if (!(at instanceof HTMLElement) || adrift(at)) return
    this.moves += 1
    this.last = at
    this.held.disconnect()
    this.held.observe(at)
    this.letGo = false
    this.lastInLayer = overlays.depth > 0 || at.closest(LAYERS) !== null
    if (this.lastInLayer || this.regaining || !document.hasFocus()) return
    if (this.pressing && pressedThrough(at)) return
    this.here = at
    this.say()
  }
  private typed(event: KeyboardEvent) {
    if (!event.isTrusted) return
    this.moves += 1
    if (['Alt', 'Control', 'Shift', 'Meta', 'AltGraph'].includes(event.key)) return
    if (event.key !== 'Escape') document.documentElement.removeAttribute(POINTING)
    if (overlays.depth > 0) return
    if (inAPage() && !this.letGo && adrift(document.activeElement)) {
      if (!mayBeCommand(event)) this.orHome()
      return
    }
    if (this.astray || this.taken()) this.orHome()
    this.say()
  }
  private say() {
    document.documentElement.removeAttribute(IN_A_PAGE)
    this.astray = false
    keyboardHere()
  }
  private window(event: Event, coming: boolean) {
    if (event.target instanceof Node || this.playing) return
    if (!coming) {
      keyboardAway()
      if (isDesktop) void this.went()
      return
    }
    const fromPage = inAPage()
    this.regaining = true
    setTimeout(() => (this.regaining = false))
    requestAnimationFrame(() => {
      if (document.hasFocus() && !fromPage) this.orHome()
    })
  }
  private async went() {
    const moves = this.moves
    if (!(await invoke('keyboard_went').catch(() => false))) return
    if (moves === this.moves) this.release()
  }
  private release() {
    document.documentElement.setAttribute(IN_A_PAGE, '')
    keyboardAway()
    this.here = null
    if (document.hasFocus() && this.played !== this.moves) {
      this.played = this.moves
      this.playing = true
      try {
        dispatchEvent(new FocusEvent('blur'))
      } finally {
        this.playing = false
      }
    }
    const at = document.activeElement
    if (overlays.keyed > 0 || adrift(at) || !(at instanceof HTMLElement)) return
    const selection = getSelection()
    const anchor = selection?.anchorNode
    if (selection && !selection.isCollapsed && anchor && at.contains(anchor)) {
      selection.removeAllRanges()
    }
    at.blur()
  }
  private settle() {
    cancelAnimationFrame(this.settling)
    const until = performance.now() + LEAVING
    const look = (first: boolean) => {
      this.settling = requestAnimationFrame(() => {
        if (overlays.depth > 0) return
        const at = document.activeElement
        const leaving = !adrift(at) && at === this.last && this.lastInLayer
        if (first || (leaving && performance.now() < until)) {
          look(false)
          return
        }
        if (this.lost() && (this.lastInLayer || this.taken())) void this.back()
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
  private async back() {
    this.astray = true
    if (!(isDesktop && (await keyboardBack()))) this.orHome()
  }
  private orHome() {
    if (overlays.depth === 0 && this.lost()) this.home()
  }
  private home() {
    const { here } = this
    if (here && standing(here)) handedBack(() => here.focus({ preventScroll: true }))
    else if (viewport.touch || !frontMayTake() || !focusShownPane()) return
    document.activeElement?.dispatchEvent(new Event('orden-keyboard-home'))
  }
}
new KeyboardHome()
