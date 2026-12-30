import { mount } from 'svelte'
import { on } from 'svelte/events'
import { every, windowInFront } from '../../platform/src/api'
import { type Box, boxOf, OPENED, pointerOn, pointing, viewport } from '../../ui-kit/src/api'
import Tip from './Tip.svelte'

interface Shown {
  label: string
  keys: string
  at: Box
  over: Element
}
class Showing {
  shown = $state.raw<Shown | null>(null)
}
export const tip = new Showing()
let drawn: object | undefined
const WAIT = 450
const CHECK = 200
const PASSING = { capture: true, passive: true }
export function follow(node: HTMLElement, label: () => string, keys: () => string | undefined, first: Event) {
  let waiting: ReturnType<typeof setTimeout> | undefined
  let away: (() => void)[] = []
  let rests = pointerOn
  const focused = (one: Element) => one.matches(':focus-visible')
  const still = () => node.isConnected && rests(node) && !node.hasAttribute(OPENED)
  const leave = () => {
    clearTimeout(waiting)
    waiting = undefined
    for (const off of away.splice(0)) off()
    if (tip.shown?.over === node) tip.shown = null
  }
  const show = () => {
    const text = label()
    if (!text || viewport.touch || !still()) return
    leave()
    drawn ??= mount(Tip, { target: document.body })
    tip.shown = { label: text, keys: keys() ?? '', at: boxOf(node), over: node }
    away = [
      every(() => (still() ? void windowInFront().then((yes) => yes || leave()) : leave()), CHECK),
      on(window, 'blur', leave),
      on(window, 'scroll', leave, PASSING),
      on(window, 'wheel', leave, PASSING),
      on(document, 'mouseout', (event) => !event.relatedTarget && leave()),
      on(document, 'visibilitychange', () => document.hidden && leave()),
    ]
  }
  const enter = () => {
    rests = pointerOn
    clearTimeout(waiting)
    const mine = setTimeout(() => void windowInFront().then((yes) => yes && waiting === mine && show()), WAIT)
    waiting = mine
  }
  const focus = () => {
    if (pointing()) return
    rests = focused
    if (document.hasFocus()) show()
  }
  const heard = [
    on(node, 'pointerenter', enter),
    on(node, 'pointerleave', leave),
    on(node, 'pointerdown', leave),
    on(node, 'focusin', focus),
    on(node, 'focusout', leave),
  ]
  if (first.type === 'focusin') focus()
  else enter()
  return () => {
    leave()
    for (const off of heard) off()
  }
}
