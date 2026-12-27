import { onceLoaded } from '@orden/contracts'
import { retried } from '../../ui-kit/src/api'
export const availabilityParts = onceLoaded(() => import('./availability-rows'))
export const statusChoice = /* @__PURE__ */ retried(() => import('./StatusChoice.svelte'))
