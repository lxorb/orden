import { needPort, portOf } from '@orden/contracts'

export { forget, invoke, isDesktop, keep as keepText, platform, storedText } from '../../platform/src/api'
export const account = () => needPort('sync.account')
export const remote = () => needPort('sync.api')
export function engine() {
  const port = portOf('hub.device')
  return port.ok ? port.value : null
}
