import { isDesktop, platform, amend, stored } from '../../platform/src/api'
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
    for (const one of keyed) {
      if (one.kind === 'chatgpt') {
        const { plans } = await import('./local/status.svelte')
        missing ||= (await plans.check({ id: one.id, kind: one.kind })).state === 'out'
      } else {
        missing ||= !(await hasKey(one.id).catch(() => true))
      }
    }
    amend(KEY, () => true)
    this.showing = missing
    return missing
  }
  dismiss(): void {
    this.showing = false
  }
}
export const keysMoved = new KeysMoved()
