import { SignIn } from '../src/lib/accounts/src/client'

export const signedIn = (token: string) => new SignIn(token, () => token)
