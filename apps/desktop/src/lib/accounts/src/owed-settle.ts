import { api, type SignIn, turnedDown } from './client'
import { only } from './account-owed'
import type { AccountSettings } from './routes'

export async function oneByOne(
  me: SignIn,
  { patch, base }: { patch: AccountSettings; base: AccountSettings },
): Promise<AccountSettings | boolean> {
  const names = Object.keys(patch)
  let last: AccountSettings | boolean = true
  for (const name of names.length > 1 ? names : []) {
    const one = await api
      .saveSettings(me, only(patch, [name]), base)
      .then((answer) => answer?.settings ?? true, turnedDown)
    if (one === false) return false
    if (one !== true) last = one
  }
  return last
}
