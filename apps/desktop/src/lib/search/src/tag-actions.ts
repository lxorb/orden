import { message, prompt } from '../../ui-kit/src/api'
import { sayNotice } from '@orden/contracts'
import { isTagName } from '@orden/markdown/tags'
import { liftedFrom, renamedTo, type TagNode } from './tag-tree'
import { workspace } from '../../workspace/src/api'

const retag = (node: TagNode, to: string | null, refused: string) =>
  workspace.retagNotes(node.path, to).catch((error: unknown) => sayNotice(message(error, refused)))
export async function renameTag(node: TagNode) {
  const typed = await prompt.ask('names', {
    title: `Rename ${node.name}`,
    value: node.name,
    confirmLabel: 'Rename',
  })
  const to = typed === null ? null : renamedTo(node.path, typed)
  if (to === null) return
  if (isTagName(to)) await retag(node, to, 'That tag could not be renamed.')
  else sayNotice('That tag could not be renamed.')
}
export async function removeTag(node: TagNode) {
  const up = liftedFrom(node.path)
  const answer = await prompt.choose('names', {
    title: `Delete ${node.name}?`,
    options: [
      ...(up ? [{ id: 'up', label: `Move up to ${up}`, primary: true }] : []),
      { id: 'away', label: 'Remove from every note', danger: true },
      { id: 'cancel', label: 'Cancel' },
    ],
  })
  if (answer === 'up' || answer === 'away')
    await retag(node, answer === 'up' ? up : null, 'That tag could not be deleted.')
}
