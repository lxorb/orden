import { workspaceView } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { keepApart, meetsByName } from '../../left-spaces/src/api'
import { prompt } from '../../ui-kit/src/api'
import { quietly } from '../../platform/src/api'
import { recordLeft } from './left-record'
import { meeting } from './meeting'
import { asksOnReturn, baseFor } from './returning'

export async function settleLocalNotes(): Promise<void> {
  const { me, user } = account
  try {
    if (!me || !user) return
    const base = baseFor(recordLeft(), user.id)
    if (base === 'mine') return
    await workspaceView().spacesKnown().catch(quietly)
    if (!account.listed) await account.loadSpaces().catch(quietly)
    const open = workspaceView().spaces.filter((one) => meetsByName(one.root, user.id))
    const met = await meeting(me, open, account.listed ? account.spaces : null)
    if (!me.stands() || !asksOnReturn(base, met.length > 0)) return
    const answer = await prompt.choose('names', {
      title: 'This device already has notes.',
      options: [
        { id: 'merge', label: 'Merge', primary: true },
        { id: 'apart', label: 'Keep separate' },
      ],
    })
    if (answer === 'merge' || !me.stands()) return
    keepApart(
      user.id,
      met.map((one) => one.root),
    )
  } finally {
    if (me?.stands() ?? true) account.settling.done()
  }
}
