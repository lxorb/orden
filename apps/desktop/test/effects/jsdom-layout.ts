import { afterEach } from 'vitest'

class NoLayout {
  observe = () => undefined
  unobserve = () => undefined
  disconnect = () => undefined
}
globalThis.ResizeObserver = NoLayout
globalThis.requestAnimationFrame = (run: FrameRequestCallback) =>
  setTimeout(() => run(performance.now()), 16) as unknown as number
globalThis.cancelAnimationFrame = (frame: number) => clearTimeout(frame)
Object.defineProperty(document, 'execCommand', { value: () => false, writable: true, configurable: true })
if (!('inert' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'inert', {
    get(this: HTMLElement) {
      return this.hasAttribute('inert')
    },
    set(this: HTMLElement, on: boolean) {
      this.toggleAttribute('inert', on)
    },
    configurable: true,
  })
}
if (typeof Element.prototype.getAnimations !== 'function') Element.prototype.getAnimations = () => []
const PLAIN = /[-\w\u0080-\uffff]/
function cssEscape(value: string): string {
  let out = ''
  for (let at = 0; at < value.length; at++) {
    const one = value.charAt(at)
    const code = value.charCodeAt(at)
    const digit = code >= 48 && code <= 57
    if (code === 0) out += '\ufffd'
    else if (code <= 31 || code === 127 || (digit && (at === 0 || (at === 1 && value.startsWith('-')))))
      out += `\\${code.toString(16)} `
    else if (one === '-' && value.length === 1) out += '\\-'
    else out += PLAIN.test(one) ? one : `\\${one}`
  }
  return out
}
const held = (globalThis as { CSS?: Partial<typeof CSS> }).CSS
if (typeof held?.escape !== 'function') {
  Object.defineProperty(globalThis, 'CSS', {
    value: { supports: () => false, ...held, escape: cssEscape },
    configurable: true,
    writable: true,
  })
}
const unfinished = new Set<() => void>()
Element.prototype.animate = function animate() {
  const played = {
    cancel: () => undefined,
    pause: () => undefined,
    play: () => undefined,
    finished: Promise.resolve(),
    currentTime: 0,
    startTime: 0,
    playState: 'finished',
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
    onfinish: null as (() => void) | null,
  }
  const finish = () => {
    if (!unfinished.delete(finish)) return
    clearTimeout(timer)
    played.onfinish?.()
  }
  const timer = setTimeout(finish, 0)
  unfinished.add(finish)
  return played as unknown as Animation
}
const ROUNDS = 20
afterEach(() => {
  for (let round = 0; round < ROUNDS && unfinished.size; round++) {
    for (const finish of [...unfinished]) finish()
  }
})
document.elementsFromPoint = () => []
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
