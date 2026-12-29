import { icon } from './icons'
import type { IconName } from './icons'

type Child = Node | string | null | false | undefined
type Attrs = Record<string, unknown>

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]) {
  const made = document.createElement(tag)
  for (const [name, value] of Object.entries(attrs)) {
    const named = name.startsWith('aria-') || name === 'draggable'
    if (value === undefined || value === null || (value === false && !named)) continue
    if (name.startsWith('on')) made.addEventListener(name.slice(2), value as EventListener)
    else made.setAttribute(name, value === true && !named ? '' : String(value))
  }
  made.append(...children.filter((child) => child !== null && child !== undefined && child !== false))
  return made
}

export function iconButton(name: IconName, tip: string, onclick: (event: MouseEvent) => void, attrs: Attrs = {}) {
  return h('button', { type: 'button', class: 'icon-button', 'data-tip': tip, 'aria-label': tip, onclick, ...attrs }, icon(name))
}

export function set(element: Element, name: string, value: string | boolean) {
  if (typeof value === 'boolean') {
    if (element.hasAttribute(name) !== value) element.toggleAttribute(name, value)
  } else if (element.getAttribute(name) !== value) element.setAttribute(name, value)
}

export function say(element: Element, text: string) {
  if (element.textContent !== text) element.textContent = text
}

export function place(element: HTMLElement, rect: { x: number; y: number; width: number; height: number }, scale = 1) {
  const { style } = element
  style.width = `${rect.width}px`
  style.height = `${rect.height}px`
  style.transform = `translate(${rect.x}px, ${rect.y}px)${scale === 1 ? '' : ` scale(${scale})`}`
}

export function keyed<T extends { id: string }, E extends HTMLElement>(
  parent: Element,
  make: (item: T) => E,
  update: (element: E, item: T) => void,
  ordered: boolean,
) {
  const kept = new Map<string, E>()
  return (items: T[]) => {
    const wanted = new Set(items.map((item) => item.id))
    for (const [id, element] of kept) {
      if (wanted.has(id)) continue
      element.remove()
      kept.delete(id)
    }
    items.forEach((item, index) => {
      let element = kept.get(item.id)
      if (!element) {
        element = make(item)
        kept.set(item.id, element)
        parent.append(element)
      }
      if (ordered && parent.children[index] !== element) parent.insertBefore(element, parent.children[index] ?? null)
      update(element, item)
    })
  }
}

export function glide(from: number, to: number, ms: number, step: (value: number) => void): () => void {
  const began = performance.now()
  let next = requestAnimationFrame(function run(now) {
    const part = Math.min(1, Math.max(0, now - began) / ms)
    const eased = 1 - (1 - part) ** 3
    step(from + (to - from) * eased)
    if (part < 1) next = requestAnimationFrame(run)
  })
  return () => cancelAnimationFrame(next)
}
