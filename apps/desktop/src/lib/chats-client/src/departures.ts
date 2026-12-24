import { departuresOf, type Holding } from '../../departures/src/api'
import { keptUntilGone } from '../../held-database/src/api'
import { forget, isNative, storedKeys } from '../../platform/src/api'
import { OWN_POINTERS } from './places'

export const BLOCKED = 'orden:chat-blocked'
const native = () => import('./native-cache')
const inApp: Holding = {
  accounts: async () => (await native()).nativeAccounts(),
  forget: async (who, all) => (await native()).forgetNative(who, all),
}
const inKeys = (key: string): Holding => ({
  accounts: () => Promise.resolve(storedKeys().flatMap((one) => (one.startsWith(key) ? [one.slice(key.length)] : []))),
  forget: (who, all) => {
    if (all) forget(key + who)
    return Promise.resolve()
  },
})
export const departures = departuresOf('chats', [
  ...(isNative ? [inApp] : []),
  keptUntilGone((kind) => /^chat(-|$)/.test(kind)),
  inKeys(`${BLOCKED}:`),
  inKeys(`${OWN_POINTERS}:`),
])
