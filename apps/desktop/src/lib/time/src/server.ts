import { timePageOf } from '@orden/sync-core'
import { request, type SignIn, unlessMissing } from '../../accounts/src/api'
import { isRecord } from '../../platform/src/api'
import type { TimeServer } from './exchange'

const ROUTE = '/v2/time'
export const accountServer = (token: SignIn): TimeServer => ({
  pull: async (since) => timePageOf(await unlessMissing(request(`${ROUTE}?since=${since}`, { token, raw: true }))),
  push: async (changes) => {
    const said = await unlessMissing(request(ROUTE, { token, raw: true, body: { changes } }))
    return isRecord(said) ? timePageOf({ entries: [], ...said }) : null
  },
})
