import { account } from '../../accounts/src/api'

export const signedIn = (): boolean => account.signIn !== null && account.guest === null
