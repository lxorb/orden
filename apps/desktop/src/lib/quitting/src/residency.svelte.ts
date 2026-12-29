import { KeptText, invoke, isDesktop, platform } from '../../platform/src/api'
import { keptInTray } from '../../parting/src/api'

type Choice = 'auto' | 'on' | 'off'
export const hasTray = isDesktop && ['windows', 'macos'].includes(platform())
function choiceOf(text: string | null): Choice {
  return text === 'on' || text === 'off' ? text : 'auto'
}
const hide = (): Promise<boolean> => invoke('agents_hold', { hide: true })
class Residency {
  readonly #kept = new KeptText('orden.tray', choiceOf)
  #chats = $state(false)
  #applied: boolean | null = null
  #told: Promise<unknown> = Promise.resolve()
  get choice(): Choice {
    return this.#kept.value
  }
  get chats(): boolean {
    return this.#chats
  }
  set chats(any: boolean) {
    this.#chats = any
    void this.apply()
  }
  get on(): boolean {
    if (!hasTray) return false
    if (this.choice !== 'auto') return this.choice === 'on'
    return this.#chats
  }
  set(on: boolean) {
    this.#kept.change(() => (on ? 'on' : 'off'))
    void this.apply()
  }
  apply(): Promise<unknown> {
    const on = this.on
    if (on !== this.#applied) {
      this.#applied = on
      keptInTray(on ? hide : null)
      if (hasTray) this.#told = invoke('tray_keep', { on })
    }
    return this.#told
  }
}
export const residency = new Residency()
