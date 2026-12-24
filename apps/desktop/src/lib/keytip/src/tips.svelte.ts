import { mount } from 'svelte'
import { on } from 'svelte/events'
import { viewport } from '../../ui-kit/src/api'
import Tip from './Tip.svelte'

interface Shown {
  label: string
  keys: string
  at: DOMRect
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
  let checking: ReturnType<typeof setInterval> | undefined
  let away: (() => void)[] = []
  let by: ':hover' | ':focus-visible' = ':hover'
  const still = () => node.isConnected && node.matches(by) && document.hasFocus()
  const leave = () => {
    clearTimeout(waiting)
    clearInterval(checking)
    for (const off of away.splice(0)) off()
    if (tip.shown?.over === node) tip.shown = null
  }
  const show = () => {
    const text = label()
    if (!text || viewport.touch || !still()) return
    leave()
    drawn ??= mount(Tip, { target: document.body })
    tip.shown = { label: text, keys: keys() ?? '', at: node.getBoundingClientRect(), over: node }
    checking = setInterval(() => !still() && leave(), CHECK)
    away = [
      on(window, 'blur', leave),
      on(window, 'scroll', leave, PASSING),
      on(window, 'wheel', leave, PASSING),
      on(document, 'mouseout', (event) => !event.relatedTarget && leave()),
      on(document, 'visibilitychange', () => document.hidden && leave()),
    ]
  }
  const enter = () => {
    by = ':hover'
    clearTimeout(waiting)
    waiting = setTimeout(show, WAIT)
  }
  const focus = () => {
    by = ':focus-visible'
    show()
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
