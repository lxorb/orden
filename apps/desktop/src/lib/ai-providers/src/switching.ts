import type { CommandExtension } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { accountName, vendorName } from './accounts'
import type { Provider } from './providers'
import { ai } from './store.svelte'

export const transcriberNow = (): Provider | null => ai.transcriber
export const canTranscribe = (): boolean => !!ai.transcriber || !!account.me
export function accountRows(): CommandExtension[] {
  return ai.vendors.flatMap((vendor) => {
    const mine = ai.accountsOf(vendor)
    if (mine.length < 2) return []
    return mine.map((one) => ({
      id: `ai-account:${one.id}`,
      touches: 'nothing',
      agents: 'reader',
      label: `AI account: ${vendorName(vendor, ai.accounts)}, ${accountName(one)}`,
      checked: ai.isActive(one.id),
      run: () => ai.activate(one.id),
    }))
  })
}
