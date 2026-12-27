import { onceLoaded, pressLoaded } from '@orden/contracts'
export { default as FillBar } from './FillBar.svelte'
const fill = onceLoaded(() => import('./fill'))
export const toggleFill = (tabId?: string) => pressLoaded(fill).then((one) => one.toggleFill(tabId))
