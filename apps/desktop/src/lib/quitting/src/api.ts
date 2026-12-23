export { holding } from './state.svelte'
export const holdToQuit = (): Promise<void> => import('./ask').then((one) => one.holdToQuit())
export { hasTray, residency } from './residency.svelte'
