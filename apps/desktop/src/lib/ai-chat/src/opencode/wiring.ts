import type { Client, Wiring } from './engine'
import { modes } from '../../../modes/src/api'

export async function openCodeWiring(): Promise<{ client: Client; wiring: Wiring }> {
  const { followEvents, opencode, startOpenCode } = await import('../../../opencode-client/src/api')
  return {
    client: opencode,
    wiring: {
      ready: (preset) => startOpenCode(modes.opencode, preset),
      follow: followEvents,
      configured: () => (typeof modes.opencode.model === 'string' ? modes.opencode.model : undefined),
    },
  }
}
