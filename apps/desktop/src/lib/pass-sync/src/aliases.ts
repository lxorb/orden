import { fetchInTime } from '../../platform/src/api'
import { addy } from './alias-addy'
import type { AliasClient, AliasFetcher, AliasService } from './alias-http'
import { simpleLogin } from './alias-simplelogin'

const SERVICES = { simplelogin: simpleLogin, addy }
export function aliasClient(
  provider: AliasService,
  key: string,
  fetcher: AliasFetcher = (input, init) => fetchInTime(input, init),
): AliasClient {
  return SERVICES[provider](key, fetcher)
}
