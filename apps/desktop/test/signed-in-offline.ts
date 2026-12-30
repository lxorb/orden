import { vi } from 'vitest'

export async function signedInOffline(id: string, chats?: string[]) {
  const token = 'the session'
  const known = { id, email: `${id}@example.com`, name: null }
  localStorage.setItem('orden:session', token)
  localStorage.setItem('orden:account-known', JSON.stringify({ token, who: id, known, chats }))
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
  const { account } = await import('../src/lib/accounts/src/api')
  void account.restore()
  return account
}
