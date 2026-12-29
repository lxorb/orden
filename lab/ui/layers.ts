import { h } from './dom'
import { icon } from './icons'
import type { IconName } from './icons'

export interface Item {
  icon: IconName
  text: string
  hint?: string
  off?: boolean
  stays?: boolean
  run: () => void
}

type Point = { x: number; y: number }
type Anchor = HTMLElement | Point

const root = document.getElementById('layers')!
const MARGIN = 8
const TIP_WAIT = 450
const NOTICE_LASTS = 4000

let open: { close: () => void } | null = null
let focus: { take: () => () => void } = { take: () => () => {} }

export const useFocus = (take: () => () => void) => (focus = { take })
export const isOpen = () => open !== null
export const closeLayer = () => open?.close()

function layer(content: HTMLElement, options: { scrim: string; anchor?: HTMLElement; closed?: () => void }) {
  closeLayer()
  hideTip()
  const giveBack = focus.take()
  const scrim = h('div', { class: `scrim ${options.scrim}`, 'data-layer': true })
  const close = () => {
    if (open?.close !== close) return
    open = null
    scrim.remove()
    content.remove()
    options.anchor?.removeAttribute('data-open')
    giveBack()
    options.closed?.()
  }
  scrim.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    close()
  })
  scrim.addEventListener('contextmenu', (event) => event.preventDefault())
  content.dataset.layer = ''
  content.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    close()
  })
  root.append(scrim, content)
  options.anchor?.setAttribute('data-open', '')
  open = { close }
  return close
}

function beside(content: HTMLElement, anchor: Anchor) {
  const { offsetWidth: width, offsetHeight: height } = content
  const from = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : new DOMRect(anchor.x, anchor.y, 0, 0)
  const below = from.bottom + (from.height ? 4 : 0)
  const x = from.left + width + MARGIN > innerWidth ? (from.width ? from.right : from.left) - width : from.left
  const y = below + height + MARGIN > innerHeight ? from.top - height - (from.height ? 4 : 0) : below
  content.style.left = `${Math.round(Math.max(MARGIN, Math.min(x, innerWidth - width - MARGIN)))}px`
  content.style.top = `${Math.round(Math.max(MARGIN, Math.min(y, innerHeight - height - MARGIN)))}px`
}

function step(list: HTMLElement, event: KeyboardEvent) {
  const rows = [...list.querySelectorAll<HTMLElement>('button:not([disabled])')]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? rows.length - 1 : at - 1, Home: 0, End: rows.length - 1 }[event.key]
  if (to === undefined) return
  event.preventDefault()
  rows.at(to % rows.length)?.focus()
}

export function menu(items: Item[], anchor: Anchor) {
  if (anchor instanceof HTMLElement && anchor.hasAttribute('data-open')) return closeLayer()
  const list = h('div', { class: 'menu', role: 'menu', tabindex: -1 })
  const close = layer(list, { scrim: 'clear', anchor: anchor instanceof HTMLElement ? anchor : undefined })
  for (const item of items) {
    const run = () => {
      if (!item.stays) close()
      item.run()
    }
    list.append(
      h(
        'button',
        { type: 'button', class: 'row', role: 'menuitem', disabled: item.off, onclick: run },
        icon(item.icon),
        h('span', { class: 'cut' }, item.text),
        item.hint ? h('span', { class: 'hint' }, item.hint) : null,
      ),
    )
  }
  list.addEventListener('keydown', (event) => step(list, event))
  beside(list, anchor)
  list.focus()
}

export function dialog(options: {
  title: string
  text?: string
  value?: string
  yes: string
  no?: string
  done: (yes: boolean, value: string) => void
}) {
  let said = false
  const input = options.value === undefined ? null : h('input', { class: 'field', value: options.value, 'aria-label': options.title })
  const answer = (yes: boolean) => {
    said = yes
    close()
  }
  const yes = h('button', { type: 'submit', class: 'button main' }, options.yes)
  const no = options.no ? h('button', { type: 'button', class: 'button', onclick: () => answer(false) }, options.no) : null
  const box = h(
    'form',
    {
      class: 'dialog',
      role: 'dialog',
      'aria-modal': true,
      'aria-label': options.title,
      onsubmit: (event: Event) => {
        event.preventDefault()
        answer(true)
      },
    },
    h('h2', {}, options.title),
    options.text ? h('p', {}, options.text) : null,
    input,
    h('div', { class: 'answers' }, no, yes),
  )
  const close = layer(box, { scrim: 'dim', closed: () => options.done(said, input?.value ?? '') })
  if (input) input.select()
  else yes.focus()
}

export function palette(items: Item[], place: string) {
  let at = 0
  let found = items
  const input = h('input', { class: 'find-field', placeholder: place, 'aria-label': place, spellcheck: false })
  const list = h('div', { class: 'found', role: 'listbox' })
  const box = h('div', { class: 'palette', role: 'dialog', 'aria-label': place }, h('label', { class: 'find' }, icon('search'), input), list)
  const run = (item: Item | undefined) => {
    if (!item) return
    close()
    item.run()
  }
  const draw = () => {
    list.replaceChildren(
      ...found.map((item, index) =>
        h(
          'button',
          {
            type: 'button',
            class: 'row',
            role: 'option',
            tabindex: -1,
            'aria-selected': index === at,
            onclick: () => run(item),
            onpointermove: () => {
              if (at === index) return
              at = index
              mark()
            },
          },
          icon(item.icon),
          h('span', { class: 'cut' }, item.text),
          item.hint ? h('span', { class: 'hint' }, item.hint) : null,
        ),
      ),
      ...(found.length ? [] : [h('p', { class: 'nothing' }, 'Nothing found')]),
    )
  }
  const mark = () => {
    ;[...list.children].forEach((row, index) => row.setAttribute('aria-selected', String(index === at)))
    list.children[at]?.scrollIntoView({ block: 'nearest' })
  }
  input.addEventListener('input', () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    found = items.filter((item) => words.every((word) => item.text.toLowerCase().includes(word)))
    at = 0
    draw()
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      return run(found[at])
    }
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!by || !found.length) return
    event.preventDefault()
    at = (at + by + found.length) % found.length
    mark()
  })
  const close = layer(box, { scrim: 'dim blur' })
  draw()
  input.focus()
}

let tip: HTMLElement | null = null
let waiting = 0
export function hideTip() {
  clearTimeout(waiting)
  tip?.remove()
  tip = null
}
export function showTip(from: HTMLElement) {
  hideTip()
  const text = from.dataset.tip
  if (!text || !from.isConnected || from.hasAttribute('data-open')) return
  tip = h('div', { class: 'tip', role: 'tooltip', 'data-layer': true }, text)
  root.append(tip)
  const rect = from.getBoundingClientRect()
  const x = rect.left + rect.width / 2 - tip.offsetWidth / 2
  const under = rect.bottom + 6
  tip.style.left = `${Math.round(Math.max(MARGIN, Math.min(x, innerWidth - tip.offsetWidth - MARGIN)))}px`
  tip.style.top = `${Math.round(under + tip.offsetHeight + MARGIN > innerHeight ? rect.top - tip.offsetHeight - 6 : under)}px`
}
addEventListener('pointerover', (event) => {
  const from = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tip]') : null
  hideTip()
  if (from && event.pointerType === 'mouse') waiting = setTimeout(() => showTip(from), TIP_WAIT)
})
document.documentElement.addEventListener('pointerleave', hideTip)
addEventListener('pointerdown', hideTip, true)
addEventListener('keydown', hideTip, true)

const notices = h('div', { class: 'notices' })
root.append(notices)
const drawn = new Map<string, HTMLElement>()
export function notice(key: string, text: string, options: { name?: IconName; part?: number; stays?: boolean } = {}) {
  let box = drawn.get(key)
  if (!box) {
    box = h('div', { class: 'notice', role: 'status', 'data-layer': true })
    drawn.set(key, box)
    notices.append(box)
  }
  const gone = () => {
    drawn.get(key)?.remove()
    drawn.delete(key)
  }
  box.replaceChildren(
    icon(options.name ?? 'info'),
    h('span', { class: 'cut', 'data-tip': text }, text),
    h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Dismiss', onclick: gone }, icon('cross')),
  )
  if (options.part !== undefined) box.append(h('i', { class: 'part', style: `scale: ${options.part} 1` }))
  const shown = String(performance.now())
  box.dataset.at = shown
  if (!options.stays) setTimeout(() => box.dataset.at === shown && gone(), NOTICE_LASTS)
}
