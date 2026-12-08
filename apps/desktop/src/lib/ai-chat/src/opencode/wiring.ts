import type { Preset } from '../../../opencode-client/src/api'
import type { Wiring } from './engine'
import { modes } from '../../../modes/src/api'

export async function openCodeWiring(): Promise<Wiring> {
  const client = await import('../../../opencode-client/src/api')
  const { opencode } = client
  let started: { preset: Preset; config: string } | null = null
  return {
    session: (title) => opencode.session(title),
    messages: (id) => opencode.messages(id),
    permissions: () => opencode.permissions(),
    questions: () => opencode.questions(),
    prompt: (id, text, how) => opencode.prompt(id, text, how),
    abort: (id) => opencode.abort(id),
    busy: (id) => opencode.busy(id),
    summarize: (id, providerID, modelID) => opencode.summarize(id, providerID, modelID),
    providers: () => opencode.providers(),
    async ready(preset) {
      const config = modes.opencode
      const said = JSON.stringify(config)
      const { state } = await client.openCodeStatus()
      if (state === 'ready' && started?.preset === preset && started.config === said) return
      await (state === 'off' ? client.startOpenCode(config, preset) : client.restartOpenCode(config, preset))
      started = { preset, config: said }
    },
    follow: (on) => client.followEvents(on),
    configured: () => (typeof modes.opencode.model === 'string' ? modes.opencode.model : undefined),
  }
}
