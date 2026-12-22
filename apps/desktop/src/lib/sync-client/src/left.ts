import { forgetAccount, leaveSpaces, leftByAnother, leftGone } from '../../left-spaces/src/api'
import { log, samePath, windows } from '../../platform/src/api'
import { prompt } from '../../ui-kit/src/api'
import { workspace } from './ports'
import type { Core } from './core'
import type { Engine } from './engine'
import type { SpaceState } from './places'

export function ownRoots(accountId: string | null): string[] {
  return workspace()
    .spaces.map((space) => space.root)
    .filter((root) => !leftByAnother(root, accountId))
}
export function leftHere(accountId: string, roots: readonly string[], keepHere: boolean): void {
  if (keepHere) forgetAccount(accountId)
  else leaveSpaces(accountId, roots)
}
function owes(engine: Engine, space: SpaceState): boolean {
  if (engine.waiting(space.id) || space.outbox.length) return true
  return [...engine.core.touched].some((id) => space.entries.has(id))
}
export function unsentSomewhere(engine: Engine): boolean {
  return [...engine.core.spaces.values()].some((space) => owes(engine, space))
}
export async function unsentRoots(
  engine: Engine,
  roots: readonly string[],
  done: (id: string) => Promise<boolean>,
): Promise<string[]> {
  const unsent: string[] = []
  for (const root of roots) {
    const space = [...engine.core.spaces.values()].find((one) => samePath(one.row.root, root))
    if (!space || !(await done(space.id)) || owes(engine, space)) unsent.push(root)
  }
  return unsent
}
export function unsentIn(core: Core, space: SpaceState): boolean {
  if (space.outbox.length) return true
  for (const doc of core.docs.values()) doc.flush()
  for (const entry of space.entries.values()) {
    if (core.hasPending(entry.id) || core.isHeld(entry.id) || core.touched.has(entry.id)) return true
  }
  return false
}
export async function leaveUnsent(): Promise<boolean> {
  const answer = await prompt.choose({
    title: 'Some changes have not reached your account yet',
    detail:
      'They stay in this browser, out of sight of anyone else who signs in here, and go up when you sign in again.',
    options: [
      { id: 'stay', label: 'Cancel' },
      { id: 'leave', label: 'Sign out', danger: true },
    ],
  })
  return answer === 'leave'
}
export async function dropLeft(roots: readonly string[]): Promise<void> {
  for (const root of roots) {
    const space = workspace().spaces.find((one) => samePath(one.root, root))
    if (!space) continue
    try {
      await workspace().dropSpace(space.id)
      leftGone(root)
    } catch (error) {
      log('warn', `sync: a space signed out of stays in this browser - ${String(error)}`)
    }
  }
  windows.say('spaces-again')
}
