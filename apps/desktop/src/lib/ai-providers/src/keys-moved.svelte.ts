import { isDesktop, platform, amend, stored, quietly } from '../../platform/src/api'
import { hasKey } from './keys'
import { ai } from './store.svelte'

const KEY = 'orden:keys-moved'
const KEYED = new Set(['anthropic', 'openai', 'gemini', 'chatgpt'])
class KeysMoved {
  showing = $state(false)
  async check(): Promise<boolean> {
    if (!isDesktop || platform() !== 'macos' || stored(KEY) === true) return false
    const keyed = ai.providers.filter((one) => KEYED.has(one.kind))
    let missing = false
    let read = true
    for (const one of keyed) {
      if (one.kind === 'chatgpt') {
        const { plans } = await import('./local/status.svelte')
        const { state } = await plans.check({ id: one.id, kind: one.kind })
        missing ||= state === 'out'
        read &&= state !== 'unknown'
      } else {
        const has = await hasKey(one.id).catch(quietly)
        missing ||= has === false
        read &&= has !== undefined
      }
    }
    if (read || missing) amend(KEY, () => true)
    this.showing = missing
    return missing
  }
  dismiss(): void {
    this.showing = false
  }
}
export const keysMoved = new KeysMoved()
