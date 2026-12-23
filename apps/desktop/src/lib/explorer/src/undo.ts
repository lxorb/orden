import { log, nameOf, pathKey, samePath } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import { type Outside, type OutsideTicket, runsBy } from '../../file-undo/src/api'
import { type Pair, put, renameTo, type Trashing, trashPaths, untrash } from './commands'
import { jobs, labelled } from './jobs.svelte'
import { relistAll } from './view.svelte'

interface Way {
  carried: (step: Outside) => (Pair & { how: 'copy' | 'move' }) | null
  alone: (step: Outside) => Promise<void>
  landed: (steps: readonly Outside[]) => void
}
export const undoOutside = (steps: readonly Outside[]): Promise<Outside[]> =>
  through(steps, {
    carried: (step) => (step.op === 'moved' ? { from: step.to, to: step.from, how: 'move' } : null),
    alone: async (step) => {
      switch (step.op) {
        case 'moved':
          await renameTo(step.to, nameOf(step.from))
          break
        case 'copied':
          await trashed(step.to)
          break
        case 'made':
          step.ticket = await trashed(step.path)
          break
        case 'trashed':
        case 'replaced':
          await back(step.ticket)
      }
    },
    landed: () => undefined,
  })
export const redoOutside = (steps: readonly Outside[]): Promise<Outside[]> =>
  through(steps, {
    carried: (step) =>
      'from' in step ? { from: step.from, to: step.to, how: step.op === 'moved' ? 'move' : 'copy' } : null,
    alone: async (step) => workspace.undone.record(await again(step)),
    landed: (went) => workspace.undone.record(...went),
  })
async function again(step: Outside): Promise<Outside> {
  switch (step.op) {
    case 'moved':
    case 'copied':
      await renameTo(step.from, nameOf(step.to))
      return step
    case 'made':
      await back(step.ticket)
      return { kind: 'outside', op: 'made', path: step.path }
    case 'trashed':
    case 'replaced':
      return { ...step, ticket: await trashed(step.ticket.path) }
  }
}
async function through(steps: readonly Outside[], { carried, alone, landed }: Way): Promise<Outside[]> {
  const left: Outside[] = []
  const pairOf = (step: Outside) => {
    const pair = carried(step)
    return pair && !samePath(pair.from, pair.to) ? pair : null
  }
  const runs = runsBy(steps, (step) => pairOf(step)?.how)
  for (const [at, some] of runs.entries()) {
    const pairs = some.flatMap((step) => pairOf(step) ?? [])
    const how = pairs[0]?.how
    if (how) {
      const { there, cancelled } = await putThere(pairs, how)
      const went = (_: Outside, one: number) => there.has(pathKey(pairs[one]?.to ?? ''))
      landed(some.filter(went))
      left.push(...some.filter((step, one) => !went(step, one)))
      if (cancelled) {
        left.push(...runs.slice(at + 1).flat())
        break
      }
    } else for (const step of some) await alone(step).catch((error: unknown) => left.push(stayed(step, error)))
  }
  relistAll()
  return left
}
function stayed(step: Outside, why: unknown): Outside {
  log('warn', `undo or redo outside the spaces: ${step.op} not done - ${String(why)}`)
  return step
}
async function putThere(pairs: readonly Pair[], how: 'copy' | 'move') {
  const plain = pairs.map(({ from, to }) => ({ from, to }))
  try {
    const { done, failed, cancelled } = await jobs.run(labelled(how, pairs.length), (id) => put(id, plain, how))
    for (const { path, why } of failed) log('warn', `undo or redo outside the spaces: ${path} stays - ${why}`)
    return { there: new Set(done.map((one) => pathKey(one.to))), cancelled }
  } catch (error) {
    log('warn', `undo or redo outside the spaces: nothing carried - ${String(error)}`)
    return { there: new Set<string>(), cancelled: false }
  }
}
async function trashed(path: string): Promise<OutsideTicket> {
  const [ticket] = await trashPaths([path]).catch((error: unknown) => {
    const why = (error as Partial<Trashing>).failed?.[0]?.why
    throw why === undefined ? error : new Error(why)
  })
  if (!ticket) throw new Error(`${path} did not go to the trash`)
  return ticket
}
async function back(ticket: OutsideTicket | undefined): Promise<void> {
  if (!ticket || !(await untrash([ticket])).length) throw new Error('it did not come back from the trash')
}
