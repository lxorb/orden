import { portOf } from '@orden/contracts'

export { forget, invoke, isDesktop, keep as keepText, platform, storedText } from '../../platform/src/api'
export function engine() {
  const port = portOf('hub.device')
  return port.ok ? port.value : null
}
