import { AGENT_WINDOW_VERBS, TOOL_NAMES } from '../../../agent-protocol/src/api'
import { occurrenceField, type Todo } from '../../../tasks-model/src/api'
import { onceLoaded, unawaited, pressLoaded, todoRev } from '@orden/contracts'
import { prompt } from '../../../ui-kit/src/api'
import { DEFAULT_ASK, TASK_TOOLS, taskPrefs, type TaskTool } from './prefs'

const chatStore = onceLoaded(() => import('./chat.svelte'))
const FINISH = [
  'When it is done and you are sure it is, tick it with update_task (done: true) by its id below; if it has an Occurrence below, pass that date as occurrence, or an empty occurrence when it says none.',
  'If you are not sure, or what it asks is unclear, or you need something from me, leave it open and say what you need in its description with update_task, passing the Rev below as if_rev.',
  'Always end with one of these two update_task calls: words in this chat alone are never read.',
].join(' ')
export function askOf(todo: Todo, ask = DEFAULT_ASK): string {
  const own = ask.trim() || DEFAULT_ASK
  const { occurrence } = occurrenceField(todo)
  const about = [
    `Todo: ${todo.title}`,
    `Id: ${todo.id}`,
    `Rev: ${todoRev(todo)}`,
    ...(todo.description ? [`Description: ${todo.description}`] : []),
    ...(todo.deadline ? [`Deadline: ${[todo.deadline, todo.deadlineTime].filter(Boolean).join(' ')}`] : []),
    ...(occurrence === undefined ? [] : [`Occurrence: ${occurrence || 'none'}`]),
    ...(todo.subtasks.length
      ? [`Subtasks: ${todo.subtasks.map((one) => `${one.done ? '[x]' : '[ ]'} ${one.title}`).join('; ')}`]
      : []),
  ]
  return `${own}\n\n${FINISH}\n\n${about.join('\n')}`
}
const verbsOf = (scope: string): string[] =>
  Object.entries(AGENT_WINDOW_VERBS)
    .filter(([, needs]) => needs === scope)
    .map(([verb]) => verb)
const TOOLS_OF: Record<TaskTool, () => string[]> = {
  browser: () => TOOL_NAMES.filter((one) => one.startsWith('browser_')),
  notes: () => verbsOf('notes.read').filter((one) => one !== 'list_tasks'),
  edits: () => [...verbsOf('notes.write'), ...verbsOf('tree')].filter((one) => one !== 'update_task'),
}
const NEEDED = ['update_task', 'list_tasks']
export const reachOf = (on: readonly TaskTool[]): string[] => [
  ...new Set([...NEEDED, ...on.flatMap((one) => TOOLS_OF[one]())]),
]
export async function doWithAi(todo: Todo, space: string): Promise<boolean> {
  if (todo.done || space === '') return false
  if (!(await prompt.confirm('chat', { title: todo.title, confirmLabel: 'Do with AI' }))) return false
  const { chat } = await pressLoaded(chatStore)
  const { mode, ask, off } = taskPrefs()
  const only = reachOf(TASK_TOOLS.filter((one) => !off.includes(one)))
  unawaited(chat.startAside(space, todo.title, mode, askOf(todo, ask), only).catch(() => undefined))
  return true
}
