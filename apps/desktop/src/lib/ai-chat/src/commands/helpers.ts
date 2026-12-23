import { TAG_NAME } from '@orden/markdown/tags'
import { endedAs, type Query, UNFINISHED } from '@orden/scan/search/query'
import { within } from '../../../platform/src/api'
import { workspace } from '../../../workspace/src/api'
import { branchThread, newThread } from '../chat/threads'
import { helpers } from '../helpers/helpers.svelte'
import type { Mode, Thread } from '../../../ai-providers/src/api'
import { textOf } from '../chat/transcript'
import type { Host } from './host'
import { tasks, type TaskKind } from './tasks.svelte'
import type { Ended } from './types'

const AT_ONCE = 3
function helperOf(parent: Thread, title: string, copy: boolean, mode?: Mode, own = false): Thread {
  const last = parent.turns.at(-1)
  const made =
    copy && last
      ? branchThread(parent, last.id, title)
      : {
          ...newThread(parent.space, parent.provider, parent.model, parent.effort, mode ?? parent.mode),
          title,
        }
  if (mode) made.mode = mode
  if (own) delete made.parent
  else made.parent = parent.id
  return made
}
async function helped(
  host: Host,
  parent: Thread,
  helper: Thread,
  text: string,
  signal: AbortSignal,
): Promise<Ended | null> {
  helpers.startedUnder(parent, helper)
  host.adopt(helper)
  try {
    return await host.turn(helper, text, { signal })
  } catch {
    return null
  } finally {
    helpers.endedUnder(helper)
  }
}
const run = (host: Host, parent: Thread, helper: Thread, kind: TaskKind, text: string, label = text) =>
  tasks.during({ thread: parent.id, kind, label, helper: helper.id }, (signal) =>
    helped(host, parent, helper, text, signal),
  )
async function told(host: Host, parent: Thread, helper: Thread, kind: TaskKind, text: string, label = text) {
  host.touched(parent)
  const ended = await run(host, parent, helper, kind, text, label)
  const failed = !ended || ended.stop === 'error'
  const words = failed ? (ended?.error ?? 'The model did not answer.') : textOf(ended.turn?.parts).trim()
  if (ended?.stop === 'stopped') host.line(parent, '', 'stopped', [helper.id])
  else host.line(parent, `↳ ${label}\n\n${words}`, undefined, [helper.id])
}
export function fork(host: Host, parent: Thread, prompt: string): void {
  const copy = helperOf(parent, parent.title, true, undefined, true)
  host.touched(parent)
  if (prompt) void run(host, parent, copy, 'fork', prompt)
  else host.adopt(copy)
}
export async function subtask(host: Host, parent: Thread, task: string): Promise<void> {
  await told(host, parent, helperOf(parent, task.slice(0, 80), true), 'subtask', task)
}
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
function inFolder(relative: string, folder: string): boolean {
  const wanted = folder
    .replace(/\\/g, '/')
    .replace(/^(\.?\/)+/, '')
    .toLowerCase()
  return relative.replace(/\\/g, '/').toLowerCase().startsWith(wanted)
}
async function batchNotes(root: string, targets: { folders: string[]; tags: string[] }) {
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
    return relative !== null && targets.folders.some((folder) => inFolder(relative, folder))
  }
  const folders = await ask(
    targets.folders.map((text): Query => ({ kind: 'path', text, fold: true })),
    EVERY_PATH,
    inOne,
  )
  const tags = await ask(
    targets.tags.map((tag): Query => ({ kind: 'tag', tag })),
    MOST_NOTES,
    () => true,
  )
  return { notes: [...paths].sort(), unfinished: UNFINISHED[endedAs(folders, tags)] }
}
function linkOf(path: string, root: string): string {
  const relative = path.startsWith(root) ? path.slice(root.length).replace(/^[\\/]+/, '') : path
  return relative.replace(/\\/g, '/').replace(/\.md$/i, '')
}
export async function batch(host: Host, parent: Thread, instruction: string): Promise<void> {
  const root = workspace.spaces.find((one) => one.id === parent.space)?.root ?? workspace.activeSpace?.root
  const targets = batchTargets(instruction)
  if (!root || (!targets.folders.length && !targets.tags.length)) {
    host.line(parent, 'Name a folder or a tag')
    return
  }
  const { notes, unfinished } = await batchNotes(root, targets)
  let done = 0
  let next = 0
  const started: string[] = []
  const one = async (signal: AbortSignal): Promise<void> => {
    while (next < notes.length && !signal.aborted) {
      const link = linkOf(notes[next++] ?? '', root)
      const helper = helperOf(parent, `${instruction.slice(0, 60)}, ${link}`, false, parent.mode)
      started.push(helper.id)
      const text = `${instruction}\n\nWork on this one note only: [[${link}]]`
      const ended = await helped(host, parent, helper, text, signal)
      if (ended && ended.stop !== 'error' && ended.stop !== 'stopped') done++
    }
  }
  host.touched(parent)
  await tasks.during({ thread: parent.id, kind: 'batch', label: instruction }, (signal) =>
    Promise.all(Array.from({ length: Math.min(AT_ONCE, notes.length) }, () => one(signal))),
  )
  const said = [`↳ ${instruction}`, `✓ ${done}/${notes.length}`, ...(unfinished === null ? [] : [unfinished])]
  host.line(parent, said.join('\n\n'), undefined, started)
}
export function researchPrompt(question: string): string {
  return [
    `Research this question: ${question}`,
    'Search the web and read the pages with your browser tools, in tabs of your own; follow the best sources and cross-check what they say.',
    'Then write a report as one new note under Research/ with create_note, named after the question:',
    'a short answer first, then the findings, each claim with a numbered citation, and the sources as a numbered list of links at the end.',
    'Answer here with the note’s name and the short answer.',
  ].join(' ')
}
export async function research(host: Host, parent: Thread, question: string): Promise<void> {
  const helper = helperOf(parent, question.slice(0, 80), false, parent.mode)
  await told(host, parent, helper, 'research', researchPrompt(question), question)
}
