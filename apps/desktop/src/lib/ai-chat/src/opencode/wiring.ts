import type { Wiring } from './engine'
import { modes } from '../../../modes/src/api'

export async function openCodeWiring(): Promise<Wiring> {
  const client = await import('../../../opencode-client/src/api')
  const { opencode } = client
  return {
    session: (title) => opencode.session(title),
    ofChat: (id, chat) => opencode.ofChat(id, chat),
    messages: (id) => opencode.messages(id),
    permissions: () => opencode.permissions(),
    questions: () => opencode.questions(),
    prompt: (id, text, how) => opencode.prompt(id, text, how),
    abort: (id) => opencode.abort(id),
    busy: (id) => opencode.busy(id),
    summarize: (id, providerID, modelID) => opencode.summarize(id, providerID, modelID),
    revert: (id, message) => opencode.revert(id, message),
    providers: () => opencode.providers(),
    async ready(preset) {
      await client.startOpenCode(modes.opencode, preset)
    },
    follow: (on) => client.followEvents(on),
    configured: () => (typeof modes.opencode.model === 'string' ? modes.opencode.model : undefined),
  }
}
