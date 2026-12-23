import { padTradeOf, padWire } from '@orden/sync-core'
import { request, type SignIn, unlessMissing } from '../../accounts/src/api'
import type { PadServer } from './sync'

export const accountPad = (token: SignIn): PadServer => ({
  trade: async (trade) =>
    padTradeOf(await unlessMissing(request('/v2/pad', { token, device: true, body: padWire(trade) }))),
})
