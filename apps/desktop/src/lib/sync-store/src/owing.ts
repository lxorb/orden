import type { SignIn } from '../../accounts/src/api'

export async function owing(signIn: SignIn | null) {
  const owed = await import('../../space-owed/src/api')
  const who = owed.holder()
  return signIn?.stands() && who ? { ...owed, signIn, who } : null
}
