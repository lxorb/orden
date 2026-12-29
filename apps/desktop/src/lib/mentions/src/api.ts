import { onceLoaded, pressLoaded } from '@orden/contracts'
import type { PeopleHere, PersonOffered, PlacedIndex } from '@orden/editor'
import { account } from '../../accounts/src/api'
import { quietly } from '../../platform/src/api'
import { sync } from '../../sync-store/src/api'

const cards = onceLoaded(() => import('../../accounts-ui/src/api'))
const lists = onceLoaded(() => import('./offered'))
const held = new Map<string, PeopleHere>()
account.forgetWithSession(() => held.clear())
export function peopleIn(root: string | null): PeopleHere | undefined {
  const space = root === null ? null : sync.remoteIdFor(root)
  const others = account.space(space)?.people
  const me = account.user?.id
  if (!space || !me || !others?.length) return undefined
  const ids = [...others, me]
  const was = held.get(space)
  if (was?.ids.join() === ids.join()) return was
  const made = peopleOf(ids, space)
  held.set(space, made)
  return made
}
const placed = new WeakMap<PlacedIndex, PlacedIndex>()
export function withPeople(index: PlacedIndex, root: string | null): PlacedIndex {
  const people = peopleIn(root)
  if (!people) return index
  const was = placed.get(index)
  if (was?.people === people) return was
  const made = { ...index, people }
  placed.set(index, made)
  return made
}
function peopleOf(ids: readonly string[], space: string): PeopleHere {
  let last: readonly PersonOffered[] | null = null
  return {
    ids,
    offered() {
      const now = lists()
        .then(({ offered }) => offered(ids, space))
        .then((found) => (last = found))
        .catch((error: unknown) => {
          quietly(error)
          return []
        })
      return last ?? now
    },
    show: (id, at) => void pressLoaded(cards).then(({ showProfile }) => showProfile(id, at, space)),
  }
}
