import { onceLoaded, pressLoaded, unawaited } from '@orden/contracts'
import type { SidebarPart } from '@orden/contracts'
import { setAiRunner, setAiWrote } from '@orden/editor'
import { archiveTool, chatsUnread, lookAtLaunch } from './unread.svelte'
export type { Listed } from './commands/todos'
export type { Panel, PanelCommand } from './commands/types'
export type { ContextKind } from './quick'
export type { Change, Edit, NoteChanges } from './review/changes'
export type { FileChange } from './review/files'
export type { Choice } from './review/plan'
export type { ReviewPanel } from './review/review.svelte'
export type { ChatHost } from './store/chat.svelte'
export type { Source } from './store/citations'
export type { Mention, MentionKind, Row } from './store/mentions'
export type { TaskTool } from './store/prefs'
export { chatsUnread, lookAtLaunch }
export function installAiRunner() {
  setAiRunner(async (ask, signal) => {
    const { answer } = await import('./answering')
    await answer(ask, signal)
  })
  setAiWrote((where, ai) =>
    unawaited(import('../../history/src/api').then(({ wroteWithAi }) => wroteWithAi(where, ai))),
  )
}
const quickly = onceLoaded(() => import('./quick.svelte'), 'typed')
export function askQuickly(): void {
  void pressLoaded(quickly).then(({ quick }) => quick.show())
}
export const chatStore = onceLoaded(() => import('./store/chat.svelte'))
const chatReveal = () => import('./store/reveal')
export const chatQuoting = () => import('./store/quote')
export const chatReplies = () => import('./commands/chats')
export const helperRun = () => import('./helpers/run')
export const chatCommands = () => import('./commands/index')
export const todoWithAi = onceLoaded(() => import('./store/do-todo'))
export const keptInstructions = () => import('./store/standing.svelte')
export const rewritingStore = () => import('./rewriting.svelte')
export const loadRewriteSheet = () => import('./RewriteSheet.svelte')
const FRESH_MARK = 'M6 2.5H3.5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V7M9.2 2.3l1.5 1.5-4.2 4.2-2 .5.5-2z'
const THREADS_MARK = 'M2 6.5a4.5 4.5 0 1 0 4.5-4.5 4.9 4.9 0 0 0-3.4 1.4L2 4.5M2 2v2.5h2.5M6.5 4v2.5l2 1'
export const askPart: SidebarPart = {
  id: 'ask',
  unread: () => chatsUnread.any,
  spaces: (ids) => void lookAtLaunch(ids),
  tools: [
    archiveTool,
    {
      id: 'new-chat',
      label: 'New chat',
      mark: FRESH_MARK,
      run: () => void pressLoaded(chatStore).then((one) => one.chat.newThread()),
    },
    {
      id: 'threads',
      label: 'Chats',
      mark: THREADS_MARK,
      command: 'app.ask',
      run: () => void pressLoaded(chatStore).then((one) => one.chat.showThreads()),
    },
  ],
  toTab: () => chatReveal().then((one) => one.chatToTab()),
}
