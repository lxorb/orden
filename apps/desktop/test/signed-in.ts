import type { SyncSignIn } from '@orden/contracts'

export const signedIn = (token: string): SyncSignIn => ({
  stands: () => true,
  lend: (to) => to(token),
  ask: (question) => question(token),
})
