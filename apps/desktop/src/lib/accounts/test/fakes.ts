import type { account, RemoteSpace } from '../src/api'
import { SignIn } from '../src/client'

type Account = NonNullable<(typeof account)['user']>
type Clear = (kept: boolean, accountGone: boolean, user: string | null, pressed: boolean) => void
export type Me = SignIn
export interface AccountDouble {
  token: string | null
  user: Account | null
  readonly known: Account | null
  readonly who: string | null
  readonly accountId: string | null
  guest: null
  spaces: RemoteSpace[]
  readonly signIn: SignIn | null
  readonly me: SignIn | null
  readonly signedIn: boolean
  readonly noAccountForSure: boolean
  forgetWithSession(clear: Clear): void
  askBeforeLeaving(ask: () => Promise<boolean>): void
  holdsNoAccount(clear: () => void): void
  loadSpaces(): Promise<void>
  change(work: () => Promise<Partial<Account>>): Promise<void>
  signOut(kept?: boolean, pressed?: boolean): void
  signInAs(id: string): void
}
export function userCalled(id: string): Account {
  return { id, email: `${id}@example.com` } as Account
}
export function accountDouble(id: string | null = 'a'): AccountDouble {
  const clears = new Set<Clear>()
  const double: AccountDouble = {
    token: id && `token-${id}`,
    user: id ? userCalled(id) : null,
    guest: null,
    spaces: [],
    get known() {
      return double.user
    },
    get who() {
      return double.accountId
    },
    get accountId() {
      return double.user?.id ?? null
    },
    get signIn() {
      return double.token ? new SignIn(double.token, () => double.token) : null
    },
    get me() {
      return double.user ? double.signIn : null
    },
    get signedIn() {
      return !!double.token && !!double.user
    },
    get noAccountForSure() {
      return !double.token
    },
    forgetWithSession: (clear) => void clears.add(clear),
    askBeforeLeaving: () => undefined,
    holdsNoAccount: () => undefined,
    loadSpaces: () => Promise.resolve(),
    change: async (work) => {
      const facts = await work()
      if (double.user) double.user = { ...double.user, ...facts }
    },
    signOut: (kept = false, pressed = true) => {
      const user = double.user?.id ?? null
      double.token = null
      double.user = null
      double.spaces = []
      for (const clear of clears) clear(kept, kept, user, pressed)
    },
    signInAs: (next) => {
      if (double.token) double.signOut()
      double.token = `token-${next}`
      double.user = userCalled(next)
    },
  }
  return double
}
export { memoryStorage } from '../../../../test/disk'
export { elapse } from '../../../../test/effects/settle'
