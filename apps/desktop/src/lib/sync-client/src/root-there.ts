import { log } from '../../platform/src/api'
import type { SpaceState } from './places'
import { invoke } from './ports'

const asked = (command: string, root: string): Promise<boolean | null> =>
  invoke<unknown>(command, { path: root }).then(
    (answer) => (typeof answer === 'boolean' ? answer : null),
    () => null,
  )
export const rootMounted = (root: string): Promise<boolean | null> => asked('root_mounted', root)
const toldAway = new Set<string>()
export async function spaceThere(space: Pick<SpaceState, 'row' | 'mounted'>): Promise<boolean> {
  const root = space.row.root
  const there = (await asked('root_there', root)) === true && (!space.mounted || (await rootMounted(root)) === true)
  if (there) toldAway.delete(root)
  else if (!toldAway.has(root)) {
    toldAway.add(root)
    log('warn', `${root} is not there, so nothing in it is changed`)
  }
  return there
}
