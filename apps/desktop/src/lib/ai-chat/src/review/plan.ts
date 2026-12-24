import type { Thread, Turn } from '../../../ai-providers/src/api'
import { type Change, changesSince, checkpoints } from './changes'
import { answerOf, type FileStep, fileStepOf, type Ran, ranIn, verbOf } from './files'

export type Choice = 'both' | 'conversation' | 'notes' | 'summarize-from' | 'summarize-to'
export type Step = { kind: 'edits'; changes: Change[] } | FileStep
export interface Plan {
  turn: Turn
  changes: Change[]
  steps: Step[]
  lasting: boolean
  choices: Choice[]
}
const LOOKS =
  /^(read_|list_|search_|get_|pdf_highlights$|approval_status$|agent_status$|browser_(snapshot|read|find|screenshot|console|network|tabs|wait|downloads)$)/
const EDITS = new Set(['edit_note', 'write_note', 'append_note', 'add_picture', 'set_property', 'set_task'])
const MOVES = new Set(['move_file', 'trash_file'])
function lasts({ part }: Ran): boolean {
  const verb = verbOf(part.verb)
  const onCanvas = verb === 'add_picture' && Array.isArray(answerOf(part)?.made)
  return onCanvas || !(LOOKS.test(verb) || EDITS.has(verb) || MOVES.has(verb))
}
export function planFor(
  thread: Pick<Thread, 'turns'>,
  turn: string,
  changes: readonly Change[],
  done: ReadonlySet<string> = new Set(),
): Plan | null {
  const marks = checkpoints(thread.turns)
  const at = marks.findIndex((one) => one.id === turn)
  const found = marks[at]
  if (!found) return null
  const since = changesSince(changes, thread.turns, turn)
  const acts: { at: number; step: FileStep }[] = []
  let lasting = false
  for (const ran of ranIn(thread.turns.slice(thread.turns.indexOf(found)))) {
    const step = fileStepOf(ran)
    if (!step) lasting ||= lasts(ran)
    else if (!done.has(step.id)) acts.push({ at: ran.part.at ?? 0, step })
  }
  const notes = since.length > 0 || acts.length > 0
  const choices: Choice[] = [
    ...(notes ? (['both'] as const) : []),
    'conversation',
    ...(notes ? (['notes'] as const) : []),
    'summarize-from',
    ...(at > 0 ? (['summarize-to'] as const) : []),
  ]
  return { turn: found, changes: since, steps: stepsBack(acts, since), lasting, choices }
}
function stepsBack(acts: readonly { at: number; step: Step }[], changes: readonly Change[]): Step[] {
  const steps: Step[] = []
  let left = [...changes]
  const edits = (these: Change[]) => {
    if (these.length) steps.push({ kind: 'edits', changes: these })
  }
  for (const { at, step } of [...acts].reverse()) {
    edits(left.filter((one) => one.at > at))
    left = left.filter((one) => one.at <= at)
    steps.push(step)
  }
  edits(left)
  return steps
}
