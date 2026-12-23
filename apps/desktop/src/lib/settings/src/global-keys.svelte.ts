import { door } from '@orden/markdown/door'
import { invoke, isDesktop } from '../../platform/src/api'

export interface GlobalKeys {
  reach: 'system' | 'portal' | 'none'
  change: boolean
  held: Record<string, string>
  refused: string[]
  run: string
}
const FLAGS: Readonly<Record<string, string>> = {
  'app.quick-add': '--quick-add',
  'agents.stop': '--stop-agents',
}
export interface Note {
  text: string
  change: boolean
}
const plain = (key: string) =>
  key
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/control/g, 'ctrl')
    .replace(/logo|meta|win/g, 'super')
export function noteFor(keys: GlobalKeys | null, id: string, shown: string | null, reachable = true): Note | null {
  const flag = FLAGS[id]
  if (!keys || !flag) return null
  const taken = { text: 'From other apps: not available, pick another key', change: false }
  if (keys.reach !== 'none' && shown !== null && !reachable) return taken
  if (keys.reach === 'system') return keys.refused.includes(id) ? taken : null
  if (keys.reach === 'none') {
    return {
      text: `From other apps: bind ${keys.run} ${flag} in your system settings`,
      change: false,
    }
  }
  const given = keys.held[id]
  if (keys.refused.includes(id) || given === '') {
    return { text: 'From other apps: set in your system settings', change: keys.change }
  }
  if (given === undefined || (shown !== null && plain(given) === plain(shown))) return null
  return { text: `From other apps: ${given}`, change: keys.change }
}
class Global {
  keys = $state.raw<GlobalKeys | null>(null)
  readonly #read = door(() => invoke<GlobalKeys>('global_keys').then((keys) => (this.keys = keys)))
  readonly #heard = door(() =>
    import('@tauri-apps/api/event').then(({ listen }) =>
      listen<GlobalKeys>('orden://global-keys', (event) => (this.keys = event.payload)),
    ),
  )
  follow() {
    if (isDesktop) for (const ask of [this.#read, this.#heard]) void ask().catch(() => undefined)
  }
  change() {
    void invoke('global_keys_change').catch(() => undefined)
  }
}
export const globalKeys = new Global()
