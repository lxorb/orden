import { chatLink } from '@orden/chats/links'
import { absurd, needPort, type NoticeLead, providePort, runCommand } from '@orden/contracts'
import { log } from './platform/src/api'
import { openAgentSession, workspace } from './workspace/src/api'
export { hearPresses } from './notify/src/api'

function open(lead: NoticeLead): void {
  switch (lead.to) {
    case 'chat':
      void needPort('chats').openLink(chatLink(lead.chat, lead.message))
      return
    case 'agent':
      openAgentSession(lead.agent)
      return
    case 'note':
      void workspace.open(lead.path)
      return
    case 'tab':
      workspace.activeTabId = lead.tab
      return
    case 'todos':
      void runCommand('views.todos')
      return
    default:
      absurd(lead)
  }
}
providePort('notices', {
  open,
  async reply(lead, words, id) {
    if (__ORDEN_APP__ === 'orden' && lead.to === 'chat' && lead.replied) {
      const { notices } = await (await import('./chats-client/src/api')).chatNotices()
      return notices.answered(lead.chat, lead.replied, words, id)
    }
    if (!__AI__ || lead.to !== 'agent' || lead.question === undefined) return true
    const { asking } = await import('./agents/src/api')
    if (asking.waits(lead.question)) {
      asking.answer(lead.question, words)
      return true
    }
    log('warn', 'agents: a reply came for a question that is gone')
    openAgentSession(lead.agent)
    return true
  },
})
