import { inboxPageOf } from '@orden/sync-core'
import { request, type SignIn, unlessMissing } from '../../accounts/src/api'
import { isRecord } from '../../platform/src/api'
import type { TodoServer } from './records'

const ROUTE = '/v2/inbox'
export const todoServer = (token: SignIn): TodoServer => ({
  pull: async (since) => inboxPageOf(await unlessMissing(request(`${ROUTE}?since=${since}`, { token, raw: true }))),
  push: async (changes) => {
    const said = await unlessMissing(request(ROUTE, { token, raw: true, body: { changes } }))
    return isRecord(said) && typeof said.cursor === 'number'
  },
})
