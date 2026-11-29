import { forget } from '../../platform/src/api'

forget('orden:terminal-quit-warn')
class Holding {
  shown = $state(false)
}
export const holding = new Holding()
