import { keep, storedText, tried } from '../../platform/src/api'

const KEY = 'orden:renamed'
const usedBefore = (): boolean =>
  (tried(() => Object.keys(localStorage)) ?? []).some((key) => key !== KEY && key.startsWith('orden:'))
class Renamed {
  showing = $state(false)
  constructor() {
    if (storedText(KEY) !== null) return
    this.showing = usedBefore()
    keep(KEY, 'told')
  }
  dismiss() {
    this.showing = false
  }
}
export const renamed = new Renamed()
