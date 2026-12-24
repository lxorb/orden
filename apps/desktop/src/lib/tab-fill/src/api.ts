import { pressLoaded } from '@orden/contracts'
export { default as FillBar } from './FillBar.svelte'
export const toggleFill = (tabId?: string) => pressLoaded(() => import('./fill')).then((one) => one.toggleFill(tabId))
