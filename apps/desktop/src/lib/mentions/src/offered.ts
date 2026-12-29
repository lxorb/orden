import type { PersonOffered } from '@orden/editor'
import { account } from '../../accounts/src/api'
import { Avatar } from '../../faces/src/api'
import { mountInTab } from '../../platform/src/api'
import { people } from '../../profiles/src/api'

const faces = new Map<string, () => Node>()
account.forgetWithSession(() => faces.clear())
function faceOf(id: string): () => Node {
  const known = faces.get(id)
  if (known) return known
  let made: HTMLElement | null = null
  const face = () => {
    if (made) return made
    made = document.createElement('span')
    made.style.display = 'contents'
    mountInTab(Avatar, made, {
      get face() {
        const person = people.of(id)
        return { name: person?.name ?? '', avatar: person?.avatar ?? null, key: id }
      },
      size: 20,
    })
    return made
  }
  faces.set(id, face)
  return face
}
export async function offered(ids: readonly string[], space: string): Promise<PersonOffered[]> {
  await people.told(ids, space)
  return ids.flatMap((id) => {
    const name = people.called(id, space)
    return name ? [{ id, name, face: faceOf(id) }] : []
  })
}
