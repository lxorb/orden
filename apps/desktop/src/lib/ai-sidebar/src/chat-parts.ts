import { sidebarParts } from '../../ai-chat/src/api'

export type { ChatHost, Choice, ContextKind, Edit, FileChange } from '../../ai-chat/src/api'
export type { Listed, Mention, MentionKind, NoteChanges, Panel } from '../../ai-chat/src/api'
export type { PanelCommand, ReviewPanel, Row, Source, TaskTool } from '../../ai-chat/src/api'
const parts = await sidebarParts()
export const { alwaysOffered, chat, chatPaths, chatToTab, checkpoints, citationLinks, citedIn } = parts
export const { compactsAt, crateAnswers, DEFAULT_ASK, dictation, estimate, estimateText } = parts
export const { filled, followPath, following, forkAt, instructionsSent, lasted, linkedAnswer } = parts
export const { mentionAt, mentionOf, minutes, noteInFront, noticeWords, ordered, outsideTool, quick, side, railOpen } =
  parts
export const { pathMenu, ranked, rememberRail, rememberTaskAsk, rememberTaskMode, rememberTaskUses } = parts
export const { replyTo, review, sameMention, seconds, SELECTION_CHIP, selectionHere } = parts
export const { sourcesFor, spaceNamed, switchBranch, TASK_TOOLS, taskAsk, taskMode } = parts
export const { tabInFront, taskUses, toggleFollow, tokens, verbOf } = parts
export const { agentName, FIRST_AGENT, openCodeAgents, openCodeSessions } = parts
