import { account } from '../../accounts/src/api'
import { nameIn } from '../../profiles/src/api'
import { busy, message, prompt } from '../../ui-kit/src/api'
import { sync } from '../../sync-store/src/api'
import type { Space } from '../../workspace/src/api'

export async function nameHere(space: Space): Promise<void> {
  const id = sync.remoteIdFor(space.root)
  if (!id || !account.user) return
  const given = await prompt.ask('app', {
    title: `Your name in ${space.name}`,
    value: account.user.nicks?.[id] ?? '',
    placeholder: account.name ?? '',
    confirmLabel: 'Save',
  })
  if (given === null) return
  try {
    await nameIn(id, given.trim())
  } catch (error) {
    busy.failed(message(error, 'that did not work'))
  }
}
