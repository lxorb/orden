import { registerSettingsPart, settingsRoot, syncStore } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { partView } from '../../ui-kit/src/api'

registerSettingsPart({
  section: 'members',
  card: true,
  shown: () => {
    const root = settingsRoot()
    return account.signedIn && root !== null && !!syncStore()?.remoteIdFor(root)
  },
  places: () => [{ label: 'Members', text: ['People', 'Role', 'Admin', 'Remove'] }],
  load: async () => partView((await import('./MembersPart.svelte')).default, () => ({})),
})
