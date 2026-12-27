import { chatLink } from '@orden/chats/links'
import { needPort, type NoticeLead, providePort, runCommand } from '@orden/contracts'
import { account } from './accounts/src/api'
import { notify, takeBack } from './notify/src/api'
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
      log('warn', `notices: a press leads where this version does not go: ${Object.keys(lead satisfies never).join()}`)
  }
}
const signedOut = (user: string | null) =>
  void takeBack((lead) => lead.to === 'chat' && account.who !== `guest:${lead.as}` && [null, lead.as].includes(user))
account.forgetWithSession((_how, user) => signedOut(user))
account.holdsNoAccount(() => signedOut(null))
providePort('notices', {
  open,
  async reply(lead, words, id) {
    if (__ORDEN_APP__ === 'orden' && lead.to === 'chat' && lead.replied) {
      const { notices } = await (await import('./chats-client/src/api')).chatNotices()
      return notices.answered(lead, lead.replied, words, id)
    }
    if (__AI__ && lead.to === 'agent' && lead.question !== undefined) {
      const { asking } = await import('./agents/src/api')
      if (asking.waits(lead.question)) {
        asking.answer(lead.question, words)
        return true
      }
    }
    notify('Not sent', words, `unsent-${id}`, lead)
    return true
  },
})
