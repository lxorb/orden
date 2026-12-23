import type { Base } from '@orden/bases'
import type { Named } from './edit'
import type { Kit } from './kit'

export function followedName(kit: Kit, start: string | undefined) {
  let name = $state(start)
  let turn: Promise<unknown> = Promise.resolve()
  return {
    get now() {
      return name
    },
    write(edit: (base: Base, at: number, name: string | undefined) => Named | null) {
      const write = async () => {
        let done: Named | null = null
        const wrote = await kit.changed((base, at) => (done = edit(base, at, name))?.base ?? base)
        if (wrote) name = (done as Named | null)?.name ?? name
      }
      turn = turn.then(write, write)
    },
  }
}
