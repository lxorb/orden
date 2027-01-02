import { TAG_NAME } from '@orden/markdown/tags'
import { endedAs, type Query, UNFINISHED } from '@orden/scan/search/query'
import { within } from '../../../platform/src/api'
import { workspace } from '../../../workspace/src/api'
import { branchThread, newThread } from '../chat/threads'
import { helpers } from '../helpers/helpers.svelte'
import type { Thread } from '../../../ai-providers/src/api'
import { textOf } from '../chat/transcript'
import { refused } from '../store/ended'
import { rootOfSpace } from './found'
import { tasks, type TaskKind } from './tasks.svelte'
import type { Ended, Panel } from './types'

const AT_ONCE = 3
const freshOf = ({ space, provider, model, effort, mode }: Thread, title: string): Thread => ({
  ...newThread(space, provider, model, effort, mode),
  title,
})
function copyOf(parent: Thread, title: string): Thread {
  const last = parent.turns.at(-1)
  return last ? branchThread(parent, last.id, title) : freshOf(parent, title)
}
async function helped(panel: Panel, parent: Thread, helper: Thread, text: string, signal: AbortSignal): Promise<Ended> {
  helpers.startedUnder(parent, helper)
  panel.adopt(helper)
  const ended = await panel.turn(helper, text, { signal }).catch(refused)
  helpers.endedUnder(helper)
  return ended
}
const run = (panel: Panel, parent: Thread, helper: Thread, kind: TaskKind, text: string, label = text) =>
  tasks.during({ thread: parent.id, kind, label, helper: helper.id }, (signal) =>
    helped(panel, parent, helper, text, signal),
  )
async function told(panel: Panel, parent: Thread, made: Thread, kind: TaskKind, text: string, label = text) {
  const helper = { ...made, parent: parent.id }
  panel.touched(parent)
  const ended = await run(panel, parent, helper, kind, text, label)
  const words = ended.stop === 'error' ? ended.error : textOf(ended.turn?.parts).trim()
  if (ended.stop === 'stopped') panel.line(parent, '', 'stopped', { threads: [helper.id] })
  else panel.line(parent, `↳ ${label}\n\n${words ?? ''}`, undefined, { threads: [helper.id] })
}
export function fork(panel: Panel, parent: Thread, prompt: string): void {
  const copy = copyOf(parent, parent.title)
  panel.touched(parent)
  if (prompt) void run(panel, parent, copy, 'fork', prompt)
  else panel.adopt(copy)
}
export const subtask = (panel: Panel, parent: Thread, task: string): Promise<void> =>
  told(panel, parent, copyOf(parent, task.slice(0, 80)), 'subtask', task)
const TAG_WORD = new RegExp(String.raw`^#${TAG_NAME}$`, 'u')
export function batchTargets(instruction: string): { folders: string[]; tags: string[] } {
  const words = instruction.split(/\s+/).map((one) => one.replace(/^@/, '').replace(/[.,;:]+$/, ''))
  return {
    folders: words.filter((one) => one.length > 1 && one.endsWith('/')),
    tags: words.filter((one) => TAG_WORD.test(one)).map((one) => one.slice(1)),
  }
}
const MOST_NOTES = 1_000
const EVERY_PATH = 1_000_000
const slashed = (path: string) => path.replace(/\\/g, '/')
const inFolder = (relative: string, folder: string): boolean =>
  slashed(relative)
    .toLowerCase()
    .startsWith(
      slashed(folder)
        .replace(/^(\.?\/)+/, '')
        .toLowerCase(),
    )
async function batchNotes(root: string, { folders, tags }: ReturnType<typeof batchTargets>) {
  const { searched } = await import('../../../search/src/api')
  const paths = new Set<string>()
  const ask = async (of: Query[], most: number, keep: (path: string) => boolean) => {
    if (!of.length) return 'whole' as const
    const answer = await searched(root, { kind: 'any', of }, most, workspace.leftOutOf(root))
    for (const hit of answer.ended === 'whole' ? answer.hits : answer.some)
      if (hit.page === undefined && !hit.tab && keep(hit.path) && paths.size < MOST_NOTES) paths.add(hit.path)
    return answer.ended
  }
  const inOne = (path: string) => {
    const relative = within(root, path)
    return relative !== null && folders.some((folder) => inFolder(relative, folder))
  }
  const named = folders.map((text): Query => ({ kind: 'path', text, fold: true }))
  const tagged = tags.map((tag): Query => ({ kind: 'tag', tag }))
  const ended = endedAs(await ask(named, EVERY_PATH, inOne), await ask(tagged, MOST_NOTES, () => true))
  return { notes: [...paths].sort(), unfinished: UNFINISHED[ended] }
}
export async function batch(panel: Panel, parent: Thread, instruction: string): Promise<void> {
  const root = rootOfSpace(parent.space)
  const targets = batchTargets(instruction)
  if (!root || (!targets.folders.length && !targets.tags.length)) {
    panel.line(parent, root ? 'Name a folder or a tag' : 'no such space')
    return
  }
  let done = 0
  const started: string[] = []
  const worker = async (left: Iterable<string>, signal: AbortSignal): Promise<void> => {
    for (const path of left) {
      if (signal.aborted) return
      const link = slashed(within(root, path) ?? path).replace(/\.md$/i, '')
      const helper = { ...freshOf(parent, `${instruction.slice(0, 60)}, ${link}`), parent: parent.id }
      started.push(helper.id)
      const ended = await helped(
        panel,
        parent,
        helper,
        `${instruction}\n\nWork on this one note only: [[${link}]]`,
        signal,
      )
      if (ended.stop !== 'error' && ended.stop !== 'stopped') done++
    }
  }
  panel.touched(parent)
  const { notes, unfinished } = await tasks.during(
    { thread: parent.id, kind: 'batch', label: instruction },
    async (signal) => {
      const found = await batchNotes(root, targets)
      const left = found.notes.values()
      await Promise.all(Array.from({ length: AT_ONCE }, () => worker(left, signal)))
      return signal.aborted ? { ...found, unfinished: 'Stopped' } : found
    },
  )
  const said = [`↳ ${instruction}`, `✓ ${done}/${notes.length}`, ...(unfinished === null ? [] : [unfinished])]
  panel.line(parent, said.join('\n\n'), undefined, { threads: started })
}
export const researchPrompt = (question: string): string =>
  [
    `Research this question: ${question}`,
    'Search the web and read the pages with your browser tools, in tabs of your own; follow the best sources and cross-check what they say.',
    'Then write a report as one new note under Research/ with create_note, named after the question:',
    'a short answer first, then the findings, each claim with a numbered citation, and the sources as a numbered list of links at the end.',
    'Answer here with the note’s name and the short answer.',
  ].join(' ')
export const research = (panel: Panel, parent: Thread, question: string): Promise<void> =>
  told(panel, parent, freshOf(parent, question.slice(0, 80)), 'research', researchPrompt(question), question)
