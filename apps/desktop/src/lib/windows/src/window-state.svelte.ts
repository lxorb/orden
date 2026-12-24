export interface Resizable {
  isMaximized(): Promise<boolean>
  isFullscreen(): Promise<boolean>
  toggleMaximize(): Promise<void>
  onResized(handler: () => void): Promise<() => void>
}
export const FULL_SCREEN_TURNED = 'orden-full-screen'
export class WindowState {
  maximized = $state(false)
  fullscreen = $state(false)
  #reading = 0
  follow(open: () => Promise<Resizable>): () => void {
    const page: Partial<EventTarget> = globalThis
    let gone = false
    let unheard: () => void = () => undefined
    void open().then(async (window) => {
      const read = () => void this.#read(window)
      const unresized = await window.onResized(read)
      unheard = () => {
        unresized()
        page.removeEventListener?.(FULL_SCREEN_TURNED, read)
      }
      if (gone) {
        unheard()
        return
      }
      page.addEventListener?.(FULL_SCREEN_TURNED, read)
      read()
    })
    return () => {
      gone = true
      this.#reading++
      unheard()
    }
  }
  async toggle(window: Resizable) {
    await window.toggleMaximize()
    await this.#read(window)
  }
  async #read(window: Resizable) {
    const reading = ++this.#reading
    const [maximized, fullscreen] = await Promise.all([window.isMaximized(), window.isFullscreen()])
    if (reading !== this.#reading) return
    this.maximized = maximized
    this.fullscreen = fullscreen
  }
}
