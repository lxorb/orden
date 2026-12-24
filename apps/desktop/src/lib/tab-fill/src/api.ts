export { default as FillBar } from './FillBar.svelte'
export const toggleFill = (tabId?: string) => import('./fill').then((one) => one.toggleFill(tabId))
