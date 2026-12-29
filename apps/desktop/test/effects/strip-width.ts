export function stripIs(wide: number): void {
  class Measured {
    constructor(private readonly told: ResizeObserverCallback) {}
    observe(target: Element) {
      queueMicrotask(() => this.told([{ target } as ResizeObserverEntry], this))
    }
    unobserve() {
      // Nothing is watched for long enough to need it.
    }
    disconnect() {
      // Said above.
    }
  }
  globalThis.ResizeObserver = Measured
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('tabs') ? wide : 0
    },
  })
  Element.prototype.getAnimations = () => []
  Element.prototype.scrollIntoView = () => undefined
}
