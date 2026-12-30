import { padTradeOf, padWire } from '@orden/sync-core'
import { request, type SignIn, unlessMissing } from '../../accounts/src/api'
import { deviceHere } from '../../hub/src/api'
import type { PadServer } from './sync'

export const accountPad = (token: SignIn): PadServer => ({
  trade: async (trade) => {
    const device = await deviceHere()
    return padTradeOf(await unlessMissing(request('/v2/pad', { token, device, body: padWire(trade) })))
  },
})
