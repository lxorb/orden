import { api, type SignIn, turnedDown } from './client'
import { only } from './account-owed'
import type { AccountSettings } from './routes'

export async function retried(
  me: SignIn,
  kept: { patch: AccountSettings; base: AccountSettings },
  error: unknown,
): Promise<AccountSettings | boolean> {
  if (!turnedDown(error)) return false
  const names = Object.keys(kept.patch)
  if (names.length < 2) return true
  let last: AccountSettings | boolean = true
  for (const name of names) {
    const patch = only(kept.patch, [name])
    const one = await api.saveSettings(me, patch, kept.base).then(
      (answer): AccountSettings | boolean => answer?.settings ?? true,
      (failed: unknown) => retried(me, { patch, base: kept.base }, failed),
    )
    if (one === false) return false
    if (one !== true) last = one
  }
  return last
}
