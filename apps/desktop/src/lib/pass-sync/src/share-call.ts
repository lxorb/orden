import { account, BASE, goneAlready, request, surely } from '../../accounts/src/api'
import { hub } from '../../sync-client/src/api'
import { fileApi, type FileApi } from './file-api'
import { ShareApi } from './share-api'

export interface Signed {
  api: ShareApi
  email: string
  origin: string
}
export const accountFiles = (): Promise<FileApi | null> => Promise.resolve(account.me && fileApi(BASE, account.me))
export function signedSharing(): Signed {
  const { me, user } = account
  if (!me || !user) throw new Error('pass: sign in to share')
  const api = new ShareApi(
    (path, method, body) => {
      const ask = () =>
        request<unknown>(path, {
          ...(method ? { method } : {}),
          ...(body === undefined ? {} : { body }),
          token: me,
        })
      if (method === 'DELETE') return surely(ask, () => ask().catch(goneAlready))
      return method === 'PUT' ? surely(ask) : ask()
    },
    () => hub.device,
  )
  return { api, email: user.email, origin: BASE === '' ? globalThis.location.origin : BASE }
}
