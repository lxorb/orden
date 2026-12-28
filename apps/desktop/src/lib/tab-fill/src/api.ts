import { onceLoaded, pressLoaded } from '@orden/contracts'

const fill = onceLoaded(() => import('./fill'))
export const toggleFill = (tabId?: string) => pressLoaded(fill).then((one) => one.toggleFill(tabId))
export const fillBar = () => fill().then((one) => one.FillBar)
